import {revalidateTag} from 'next/cache'
import {NextResponse, type NextRequest} from 'next/server'
import {guard} from '@/lib/server/session'
import {writeClient} from '@/lib/server/sanityWrite'
import {planDayWrites, randomKey, type ExistingDay, type NewItem} from '@/sanity/tools/archiveImport/core'
import type {PostPayload} from '@/lib/publish/types'

export const maxDuration = 60

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Add the images to that day's entry in the feed, published right away. */
export async function POST(req: NextRequest) {
  const denied = guard(req)
  if (denied) return denied
  const p = (await req.json()) as PostPayload
  if (!DATE.test(p.date) || !p.images?.length) return NextResponse.json({ok: false, error: 'Nothing to publish'}, {status: 400})

  const people = p.people.map((x) => x.name).filter(Boolean)
  const tags = p.tags.map((t) => t.replace(/^#/, '')).filter(Boolean)
  const items = p.images.map((img, i) => {
    // the post text becomes the caption: on every image for single posts, on the first image otherwise
    const caption = img.caption?.trim() || (p.mode === 'single' || i === 0 ? p.text.trim() : '')
    return {
      _type: 'feedImage',
      _key: randomKey(),
      image: {_type: 'image', asset: {_type: 'reference', _ref: img.assetId}},
      ...(img.takenAt ? {takenAt: img.takenAt} : {}),
      ...(caption ? {caption: caption.slice(0, 500)} : {}),
      ...(tags.length ? {tags} : {}),
      ...(people.length ? {people} : {}),
    }
  })

  try {
    const client = writeClient()
    const existing = await client.fetch<ExistingDay[]>(`*[_type == "day" && date == $date]`, {date: p.date})
    const muts = planDayWrites(p.date, items as unknown as NewItem[], existing, 'publish')
    const tx = client.transaction()
    for (const m of muts) {
      if ('createIfNotExists' in m) tx.createIfNotExists(m.createIfNotExists as never)
      else if ('create' in m) tx.create(m.create as never)
      else tx.patch(m.patch.id, (pt) => pt.setIfMissing(m.patch.setIfMissing).insert('after', 'items[-1]', m.patch.insert.items))
    }
    await tx.commit({autoGenerateArrayKeys: false})
    revalidateTag('sanity', {expire: 0})
    const dayId = (existing.find((d) => !d._id.startsWith('drafts.')) || existing[0])?._id.replace(/^drafts\./, '') || `day-${p.date}`
    return NextResponse.json({ok: true, links: ['/'], keys: items.map((i) => i._key), dayId})
  } catch (e) {
    return NextResponse.json({ok: false, error: (e as Error).message}, {status: 500})
  }
}

/** After the social posts go out, save their links on the feed items ("Also on X, Instagram…"). */
export async function PATCH(req: NextRequest) {
  const denied = guard(req)
  if (denied) return denied
  const {dayId, keys, links} = (await req.json()) as {dayId: string; keys: string[]; links: {network: string; url: string}[]}
  if (!dayId || !keys?.length || !links?.length) return NextResponse.json({ok: true})
  const client = writeClient()
  const syndication = links.map((l) => ({_type: 'syndicationLink', _key: randomKey(), network: l.network, url: l.url}))
  const ids = [dayId, `drafts.${dayId}`]
  const found = await client.fetch<string[]>(`*[_id in $ids]._id`, {ids})
  const tx = client.transaction()
  for (const id of found) {
    let pt = client.patch(id)
    for (const k of keys) pt = pt.set({[`items[_key=="${k}"].syndication`]: syndication})
    tx.patch(pt)
  }
  await tx.commit({autoGenerateArrayKeys: false}).catch(() => null)
  revalidateTag('sanity', {expire: 0})
  return NextResponse.json({ok: true})
}
