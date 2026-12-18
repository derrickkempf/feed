import 'server-only'
import {api, env, expiresAt, fetchImage, form, jpegUrl, type Provider} from './common'
import {planPosts} from '@/lib/publish/plan'
import type {Connection} from '../tokens'

/** "Share on LinkedIn" + "Sign In with LinkedIn using OpenID Connect" products. Posts to your personal profile. */
const VERSION = process.env.LINKEDIN_VERSION || '202609'
const REST = 'https://api.linkedin.com/rest'

const headers = (c: Connection) => ({
  Authorization: `Bearer ${c.accessToken}`,
  'LinkedIn-Version': VERSION,
  'X-Restli-Protocol-Version': '2.0.0',
})

/** LinkedIn's "little text" format needs these characters escaped. */
const esc = (s: string) => s.replace(/[\\|{}@\[\]()<>#*_~]/g, (m) => `\\${m}`)
const tagText = (t: string) => {
  const clean = t.replace(/^#/, '').replace(/[^\p{L}\p{N}_]/gu, '')
  return clean ? `{hashtag|\\#|${clean}}` : ''
}

async function uploadImage(c: Connection, url: string) {
  const {data} = await api(`${REST}/images?action=initializeUpload`, {
    label: 'LinkedIn',
    method: 'POST',
    headers: {...headers(c), 'Content-Type': 'application/json'},
    body: JSON.stringify({initializeUploadRequest: {owner: `urn:li:person:${c.account.id}`}}),
  })
  const {uploadUrl, image} = data.value
  const buf = await fetchImage(url)
  const put = await fetch(uploadUrl, {method: 'PUT', headers: {Authorization: `Bearer ${c.accessToken}`}, body: new Uint8Array(buf)})
  if (!put.ok) throw new Error(`LinkedIn image upload: ${put.status}`)
  return image as string
}

export const linkedin: Provider = {
  net: 'linkedin',
  env: ['LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET'],
  usesPkce: false,
  authorizeUrl: ({redirectUri, state}) =>
    `https://www.linkedin.com/oauth/v2/authorization?${new URLSearchParams({
      response_type: 'code',
      client_id: env('LINKEDIN_CLIENT_ID'),
      redirect_uri: redirectUri,
      state,
      scope: 'openid profile w_member_social',
    })}`,
  async exchange({code, redirectUri}) {
    const {data: t} = await api('https://www.linkedin.com/oauth/v2/accessToken', {
      label: 'LinkedIn',
      method: 'POST',
      headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: form({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: env('LINKEDIN_CLIENT_ID'),
        client_secret: env('LINKEDIN_CLIENT_SECRET'),
      }),
    })
    const {data: me} = await api('https://api.linkedin.com/v2/userinfo', {label: 'LinkedIn', headers: {Authorization: `Bearer ${t.access_token}`}})
    return {
      accessToken: t.access_token,
      refreshToken: t.refresh_token,
      expiresAt: expiresAt(t.expires_in),
      account: {id: me.sub, name: me.name},
      connectedAt: Date.now(),
    }
  },
  async refresh(c) {
    // refresh tokens are only issued to some apps; otherwise reconnect every ~60 days
    if (!c.refreshToken || !c.expiresAt || c.expiresAt - Date.now() > 24 * 3600_000) return null
    const {data: t} = await api('https://www.linkedin.com/oauth/v2/accessToken', {
      label: 'LinkedIn',
      method: 'POST',
      headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: form({
        grant_type: 'refresh_token',
        refresh_token: c.refreshToken,
        client_id: env('LINKEDIN_CLIENT_ID'),
        client_secret: env('LINKEDIN_CLIENT_SECRET'),
      }),
    })
    return {...c, accessToken: t.access_token, refreshToken: t.refresh_token || c.refreshToken, expiresAt: expiresAt(t.expires_in)}
  },
  async publish(c, p) {
    const links: string[] = []
    const people = p.people.map((pp) => pp.name).filter(Boolean)
    for (const post of planPosts(p, 20, false)) {
      const ids: {id: string; altText?: string}[] = []
      for (const img of post.images) ids.push({id: await uploadImage(c, jpegUrl(img, 2400)), altText: img.caption?.slice(0, 4000)})
      const parts = [esc(post.text.trim())]
      if (post.decorate && people.length) parts.push(esc(`With ${people.join(', ')}`))
      if (post.decorate && p.tags.length) parts.push(p.tags.map(tagText).filter(Boolean).join(' '))
      const content = ids.length === 1 ? {media: ids[0]} : {multiImage: {images: ids}}
      const {res} = await api(`${REST}/posts`, {
        label: 'LinkedIn post',
        method: 'POST',
        headers: {...headers(c), 'Content-Type': 'application/json'},
        body: JSON.stringify({
          author: `urn:li:person:${c.account.id}`,
          commentary: parts.filter(Boolean).join('\n\n').slice(0, 3000),
          visibility: 'PUBLIC',
          distribution: {feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: []},
          content,
          lifecycleState: 'PUBLISHED',
          isReshareDisabledByAuthor: false,
        }),
      })
      const urn = res.headers.get('x-restli-id')
      links.push(urn ? `https://www.linkedin.com/feed/update/${urn}/` : 'https://www.linkedin.com/feed/')
    }
    return links
  },
}
