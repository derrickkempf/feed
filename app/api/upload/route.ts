import {NextResponse, type NextRequest} from 'next/server'
import {guard} from '@/lib/server/session'
import {writeClient} from '@/lib/server/sanityWrite'

export const maxDuration = 60

/** One image → Sanity asset. The browser shrinks files over ~4 MB first (Vercel's request limit). */
export async function POST(req: NextRequest) {
  const denied = guard(req)
  if (denied) return denied
  const fd = await req.formData()
  const file = fd.get('file')
  if (!(file instanceof File)) return NextResponse.json({error: 'No file'}, {status: 400})
  if (!/^image\//.test(file.type) && !/\.(heic|heif)$/i.test(file.name)) {
    return NextResponse.json({error: 'Only images can be posted'}, {status: 400})
  }
  try {
    const asset = await writeClient().assets.upload('image', Buffer.from(await file.arrayBuffer()), {
      filename: file.name,
      contentType: file.type || undefined,
      extract: ['exif', 'location', 'lqip', 'palette', 'blurhash'],
    })
    const dim = (asset.metadata as {dimensions?: {width: number; height: number}})?.dimensions
    return NextResponse.json({assetId: asset._id, url: asset.url, w: dim?.width ?? 0, h: dim?.height ?? 0})
  } catch (e) {
    return NextResponse.json({error: `Upload failed: ${(e as Error).message}`}, {status: 500})
  }
}
