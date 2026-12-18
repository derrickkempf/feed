import 'server-only'
import {createHash, createHmac, timingSafeEqual} from 'node:crypto'
import {cookies} from 'next/headers'
import {NextResponse, type NextRequest} from 'next/server'

/**
 * Owner session: one password (ADMIN_PASSWORD), one signed HTTP-only cookie.
 * Cookie value = "<expiresAtMs>.<hmac>" signed with SESSION_SECRET.
 */
export const SESSION_COOKIE = 'dk_owner'
const MAX_AGE = 60 * 60 * 24 * 30 // 30 days

function secret() {
  const s = process.env.SESSION_SECRET
  if (!s || s.length < 32) throw new Error('SESSION_SECRET must be set (32+ characters)')
  return s
}

const sign = (value: string) => createHmac('sha256', secret()).update(value).digest('base64url')

const safeEqual = (a: string, b: string) => {
  const ha = createHash('sha256').update(a).digest()
  const hb = createHash('sha256').update(b).digest()
  return timingSafeEqual(ha, hb)
}

export function checkPassword(input: string) {
  const pw = process.env.ADMIN_PASSWORD
  if (!pw) throw new Error('ADMIN_PASSWORD is not set')
  return safeEqual(input, pw)
}

export function createSessionValue() {
  const exp = String(Date.now() + MAX_AGE * 1000)
  return `${exp}.${sign(exp)}`
}

export function isValidSession(value?: string | null) {
  if (!value) return false
  const [exp, sig] = value.split('.')
  if (!exp || !sig || Number(exp) < Date.now()) return false
  try {
    return safeEqual(sig, sign(exp))
  } catch {
    return false
  }
}

export const sessionCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
  maxAge: MAX_AGE,
}

/** For server components / pages. */
export async function isOwner() {
  const jar = await cookies()
  return isValidSession(jar.get(SESSION_COOKIE)?.value)
}

/**
 * For API routes. Returns a 401/403 response to send back, or null when the request is allowed.
 * State-changing requests must also come from this site (Origin check on top of SameSite=Lax).
 */
export function guard(req: NextRequest): NextResponse | null {
  if (!isValidSession(req.cookies.get(SESSION_COOKIE)?.value)) {
    return NextResponse.json({error: 'Not logged in'}, {status: 401})
  }
  if (req.method !== 'GET') {
    const origin = req.headers.get('origin')
    if (origin && origin !== req.nextUrl.origin && origin !== siteOrigin(req)) {
      return NextResponse.json({error: 'Bad origin'}, {status: 403})
    }
  }
  return null
}

/** Public origin of the site; set SITE_URL in production so OAuth redirect URIs are stable. */
export function siteOrigin(req: NextRequest) {
  return (process.env.SITE_URL || req.nextUrl.origin).replace(/\/+$/, '')
}
