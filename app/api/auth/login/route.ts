import {NextResponse, type NextRequest} from 'next/server'
import {checkPassword, createSessionValue, SESSION_COOKIE, sessionCookieOptions} from '@/lib/server/session'

export async function POST(req: NextRequest) {
  const {password} = (await req.json().catch(() => ({}))) as {password?: string}
  let ok = false
  try {
    ok = typeof password === 'string' && checkPassword(password)
  } catch (e) {
    return NextResponse.json({error: (e as Error).message}, {status: 500})
  }
  if (!ok) {
    await new Promise((r) => setTimeout(r, 800)) // slow down guessing
    return NextResponse.json({error: 'Wrong password'}, {status: 401})
  }
  const res = NextResponse.json({ok: true})
  res.cookies.set(SESSION_COOKIE, createSessionValue(), sessionCookieOptions)
  return res
}
