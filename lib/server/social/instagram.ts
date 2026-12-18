import 'server-only'
import {api, env, form, jpegUrl, type Provider} from './common'
import {handle, planPosts, withExtras} from '@/lib/publish/plan'
import type {Connection} from '../tokens'

/**
 * Instagram API with Instagram Login (professional accounts: Business or Creator).
 * Images are passed by URL, so Instagram fetches them straight from the Sanity CDN as JPEG.
 */
const V = process.env.INSTAGRAM_GRAPH_VERSION || 'v24.0'
const G = `https://graph.instagram.com/${V}`
const DAY = 86_400_000

async function createContainer(c: Connection, params: Record<string, string>) {
  const {data} = await api(`${G}/${c.account.id}/media`, {
    label: 'Instagram',
    method: 'POST',
    body: form({...params, access_token: c.accessToken}),
  })
  return data.id as string
}

async function waitReady(c: Connection, id: string) {
  for (let i = 0; i < 20; i++) {
    const {data} = await api(`${G}/${id}?${new URLSearchParams({fields: 'status_code,status', access_token: c.accessToken})}`, {label: 'Instagram'})
    if (data.status_code === 'FINISHED') return
    if (data.status_code === 'ERROR' || data.status_code === 'EXPIRED') throw new Error(`Instagram: ${data.status || data.status_code}`)
    await new Promise((r) => setTimeout(r, 1500))
  }
  throw new Error('Instagram: media took too long to process')
}

export const instagram: Provider = {
  net: 'instagram',
  env: ['INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET'],
  usesPkce: false,
  authorizeUrl: ({redirectUri, state}) =>
    `https://www.instagram.com/oauth/authorize?${new URLSearchParams({
      client_id: env('INSTAGRAM_APP_ID'),
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'instagram_business_basic,instagram_business_content_publish',
      state,
    })}`,
  async exchange({code, redirectUri}) {
    const {data: short} = await api('https://api.instagram.com/oauth/access_token', {
      label: 'Instagram',
      method: 'POST',
      body: form({
        client_id: env('INSTAGRAM_APP_ID'),
        client_secret: env('INSTAGRAM_APP_SECRET'),
        grant_type: 'authorization_code',
        redirect_uri: redirectUri,
        code,
      }),
    })
    const s = short.data?.[0] || short
    const {data: long} = await api(
      `https://graph.instagram.com/access_token?${new URLSearchParams({
        grant_type: 'ig_exchange_token',
        client_secret: env('INSTAGRAM_APP_SECRET'),
        access_token: s.access_token,
      })}`,
      {label: 'Instagram'},
    )
    const {data: me} = await api(`${G}/me?${new URLSearchParams({fields: 'user_id,username,name', access_token: long.access_token})}`, {
      label: 'Instagram',
    })
    return {
      accessToken: long.access_token,
      expiresAt: Date.now() + (long.expires_in || 60 * 86400) * 1000,
      account: {id: String(me.user_id || me.id), name: me.name, handle: `@${me.username}`, url: `https://instagram.com/${me.username}`},
      connectedAt: Date.now(),
    }
  },
  async refresh(c) {
    // long-lived tokens last 60 days and can be refreshed once they are a day old
    if (!c.expiresAt || c.expiresAt - Date.now() > 20 * DAY || Date.now() - c.connectedAt < DAY) return null
    const {data} = await api(
      `https://graph.instagram.com/refresh_access_token?${new URLSearchParams({grant_type: 'ig_refresh_token', access_token: c.accessToken})}`,
      {label: 'Instagram'},
    )
    return {...c, accessToken: data.access_token, expiresAt: Date.now() + data.expires_in * 1000}
  },
  async publish(c, p) {
    const links: string[] = []
    const ratio: [number, number] = [0.8, 1.91]
    const tagged = p.people.map((pp) => handle(pp.instagram)).filter(Boolean)
    const userTags = JSON.stringify(
      tagged.slice(0, 20).map((username, i) => ({username, x: 0.2 + ((i * 0.15) % 0.6), y: 0.85 - ((i * 0.1) % 0.5)})),
    )
    for (const post of planPosts(p, 10, false)) {
      // mentions are done as real photo tags, so the caption only gets hashtags
      const caption = (post.decorate ? withExtras(post.text, p.tags.slice(0, 30), [], 'instagram') : post.text).slice(0, 2200)
      let creation: string
      if (post.images.length === 1) {
        creation = await createContainer(c, {
          image_url: jpegUrl(post.images[0], 1440, ratio),
          caption,
          ...(tagged.length ? {user_tags: userTags} : {}),
        })
      } else {
        const children: string[] = []
        for (const img of post.images) {
          children.push(
            await createContainer(c, {
              image_url: jpegUrl(img, 1440, ratio),
              is_carousel_item: 'true',
              ...(tagged.length && children.length === 0 ? {user_tags: userTags} : {}),
            }),
          )
        }
        for (const id of children) await waitReady(c, id)
        creation = await createContainer(c, {media_type: 'CAROUSEL', children: children.join(','), caption})
      }
      await waitReady(c, creation)
      const {data: pub} = await api(`${G}/${c.account.id}/media_publish`, {
        label: 'Instagram publish',
        method: 'POST',
        body: form({creation_id: creation, access_token: c.accessToken}),
      })
      const {data: m} = await api(`${G}/${pub.id}?${new URLSearchParams({fields: 'permalink', access_token: c.accessToken})}`, {
        label: 'Instagram',
      }).catch(() => ({data: {} as {permalink?: string}}))
      links.push(m.permalink || c.account.url || 'https://instagram.com')
    }
    return links
  },
}
