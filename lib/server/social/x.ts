import 'server-only'
import {api, env, expiresAt, fetchImage, form, jpegUrl, type Provider} from './common'
import {fitX, handle, hashtag, planPosts} from '@/lib/publish/plan'
import type {Connection} from '../tokens'

const API = 'https://api.x.com/2'
const SCOPES = 'tweet.read tweet.write users.read media.write offline.access'

const basic = () => `Basic ${Buffer.from(`${env('X_CLIENT_ID')}:${env('X_CLIENT_SECRET')}`).toString('base64')}`

async function token(body: Record<string, string>) {
  const {data} = await api(`${API}/oauth2/token`, {
    label: 'X',
    method: 'POST',
    headers: {Authorization: basic(), 'Content-Type': 'application/x-www-form-urlencoded'},
    body: form(body),
  })
  return data as {access_token: string; refresh_token?: string; expires_in?: number}
}

const auth = (c: Connection) => ({Authorization: `Bearer ${c.accessToken}`})

async function uploadImage(c: Connection, url: string, alt?: string) {
  const buf = await fetchImage(url)
  const fd = new FormData()
  fd.append('media', new Blob([new Uint8Array(buf)], {type: 'image/jpeg'}), 'image.jpg')
  fd.append('media_category', 'tweet_image')
  fd.append('media_type', 'image/jpeg')
  const {data} = await api(`${API}/media/upload`, {label: 'X media upload', method: 'POST', headers: auth(c), body: fd})
  const id = data?.data?.id || data?.media_id_string
  if (!id) throw new Error('X media upload: no media id returned')
  if (alt) {
    await api(`${API}/media/metadata`, {
      label: 'X alt text',
      method: 'POST',
      headers: {...auth(c), 'Content-Type': 'application/json'},
      body: JSON.stringify({id, metadata: {alt_text: {text: alt.slice(0, 1000)}}}),
    }).catch(() => null) // alt text is a nice-to-have
  }
  return String(id)
}

export const x: Provider = {
  net: 'x',
  env: ['X_CLIENT_ID', 'X_CLIENT_SECRET'],
  usesPkce: true,
  authorizeUrl: ({redirectUri, state, challenge}) =>
    `https://x.com/i/oauth2/authorize?${new URLSearchParams({
      response_type: 'code',
      client_id: env('X_CLIENT_ID'),
      redirect_uri: redirectUri,
      scope: SCOPES,
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    })}`,
  async exchange({code, redirectUri, verifier}) {
    const t = await token({grant_type: 'authorization_code', code, redirect_uri: redirectUri, code_verifier: verifier})
    const {data: me} = await api(`${API}/users/me`, {label: 'X', headers: {Authorization: `Bearer ${t.access_token}`}})
    return {
      accessToken: t.access_token,
      refreshToken: t.refresh_token,
      expiresAt: expiresAt(t.expires_in),
      account: {id: me.data.id, name: me.data.name, handle: `@${me.data.username}`, url: `https://x.com/${me.data.username}`},
      connectedAt: Date.now(),
    }
  },
  async refresh(c) {
    if (!c.refreshToken || !c.expiresAt || c.expiresAt - Date.now() > 5 * 60_000) return null
    const t = await token({grant_type: 'refresh_token', refresh_token: c.refreshToken, client_id: env('X_CLIENT_ID')})
    return {...c, accessToken: t.access_token, refreshToken: t.refresh_token || c.refreshToken, expiresAt: expiresAt(t.expires_in)}
  },
  async publish(c, p) {
    const links: string[] = []
    const mentions = p.people.map((pp) => handle(pp.x)).filter(Boolean).map((h) => `@${h}`).join(' ')
    const extras = [mentions, p.tags.map(hashtag).join(' ')].filter(Boolean).join('\n')
    let prev: string | null = null
    for (const post of planPosts(p, 4, true)) {
      const media_ids = []
      for (const img of post.images) media_ids.push(await uploadImage(c, jpegUrl(img, 2048), img.caption))
      const text = post.decorate ? fitX(post.text, extras) : fitX(post.text, '')
      const body: Record<string, unknown> = {media: {media_ids}}
      if (text) body.text = text
      if (post.reply && prev) body.reply = {in_reply_to_tweet_id: prev}
      const {data} = await api(`${API}/tweets`, {
        label: 'X post',
        method: 'POST',
        headers: {...auth(c), 'Content-Type': 'application/json'},
        body: JSON.stringify(body),
      })
      prev = data.data.id
      links.push(`https://x.com/${(c.account.handle || '').replace('@', '') || 'i'}/status/${prev}`)
    }
    return links
  },
}
