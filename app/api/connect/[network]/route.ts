import {createHash, randomBytes} from 'node:crypto'
import {NextResponse, type NextRequest} from 'next/server'
import {guard, siteOrigin} from '@/lib/server/session'
import {isConfigured, isNetwork, providers} from '@/lib/server/social'
import {removeConnection} from '@/lib/server/tokens'

/** GET /api/connect/{network} → off to the network's login screen. */
export async function GET(req: NextRequest, {params}: {params: Promise<{network: string}>}) {
  const denied = guard(req)
  if (denied) return NextResponse.redirect(new URL('/login', req.url))
  const {network} = await params
  if (!isNetwork(network)) return new NextResponse('Unknown network', {status: 404})
  if (!isConfigured(network)) {
    return NextResponse.redirect(new URL(`/connections?error=${encodeURIComponent(`${network} app keys are not set`)}`, req.url))
  }
  const p = providers[network]
  const state = randomBytes(16).toString('base64url')
  const verifier = randomBytes(32).toString('base64url')
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  const redirectUri = `${siteOrigin(req)}/api/connect/${network}/callback`
  const res = NextResponse.redirect(p.authorizeUrl({redirectUri, state, challenge}))
  res.cookies.set(`oauth_${network}`, `${state}.${verifier}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    path: '/',
    maxAge: 600,
  })
  return res
}

/** DELETE /api/connect/{network} → forget the stored login. */
export async function DELETE(req: NextRequest, {params}: {params: Promise<{network: string}>}) {
  const denied = guard(req)
  if (denied) return denied
  const {network} = await params
  if (!isNetwork(network)) return NextResponse.json({error: 'Unknown network'}, {status: 404})
  await removeConnection(network)
  return NextResponse.json({ok: true})
}
