import 'server-only'
import {api, env, expiresAt, form, type Provider} from './common'

/**
 * YouTube has no API for image or community posts, so images go up as Shorts:
 * the browser renders a short vertical video from the images and uploads it with a
 * short-lived access token from /api/publish/youtube/token.
 */
const TOKEN = 'https://oauth2.googleapis.com/token'

export const youtube: Provider = {
  net: 'youtube',
  env: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'],
  usesPkce: true,
  authorizeUrl: ({redirectUri, state, challenge}) =>
    `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
      client_id: env('GOOGLE_CLIENT_ID'),
      redirect_uri: redirectUri,
      response_type: 'code',
      scope: 'https://www.googleapis.com/auth/youtube.upload https://www.googleapis.com/auth/youtube.readonly',
      access_type: 'offline',
      prompt: 'consent',
      include_granted_scopes: 'true',
      state,
      code_challenge: challenge,
      code_challenge_method: 'S256',
    })}`,
  async exchange({code, redirectUri, verifier}) {
    const {data: t} = await api(TOKEN, {
      label: 'Google',
      method: 'POST',
      body: form({
        code,
        client_id: env('GOOGLE_CLIENT_ID'),
        client_secret: env('GOOGLE_CLIENT_SECRET'),
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
        code_verifier: verifier,
      }),
    })
    const {data: ch} = await api('https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true', {
      label: 'YouTube',
      headers: {Authorization: `Bearer ${t.access_token}`},
    })
    const c = ch.items?.[0]
    if (!c) throw new Error('This Google account has no YouTube channel')
    return {
      accessToken: t.access_token,
      refreshToken: t.refresh_token,
      expiresAt: expiresAt(t.expires_in),
      account: {id: c.id, name: c.snippet?.title, handle: c.snippet?.customUrl, url: `https://www.youtube.com/channel/${c.id}`},
      connectedAt: Date.now(),
    }
  },
  async refresh(c) {
    // the browser upload can take a few minutes, so keep at least 30 minutes on the token
    if (!c.refreshToken || !c.expiresAt || c.expiresAt - Date.now() > 30 * 60_000) return null
    const {data: t} = await api(TOKEN, {
      label: 'Google',
      method: 'POST',
      body: form({
        client_id: env('GOOGLE_CLIENT_ID'),
        client_secret: env('GOOGLE_CLIENT_SECRET'),
        refresh_token: c.refreshToken,
        grant_type: 'refresh_token',
      }),
    })
    return {...c, accessToken: t.access_token, expiresAt: expiresAt(t.expires_in)}
  },
}
