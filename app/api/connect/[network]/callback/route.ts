import {NextResponse, type NextRequest} from 'next/server'
import {guard, siteOrigin} from '@/lib/server/session'
import {isNetwork, providers} from '@/lib/server/social'
import {saveConnection} from '@/lib/server/tokens'

export async function GET(req: NextRequest, {params}: {params: Promise<{network: string}>}) {
  const {network} = await params
  const back = (q: string) => {
    const res = NextResponse.redirect(new URL(`/connections?${q}`, req.url))
    res.cookies.delete(`oauth_${network}`)
    return res
  }
  if (guard(req)) return NextResponse.redirect(new URL('/login', req.url))
  if (!isNetwork(network)) return back('error=Unknown+network')

  const sp = req.nextUrl.searchParams
  const err = sp.get('error_description') || sp.get('error')
  if (err) return back(`error=${encodeURIComponent(err)}`)

  const [state, verifier] = (req.cookies.get(`oauth_${network}`)?.value || '').split('.')
  const code = sp.get('code')
  if (!code || !state || sp.get('state') !== state) return back('error=Login+expired.+Try+again.')

  try {
    const conn = await providers[network].exchange({
      code: code.replace(/#_$/, ''), // Instagram appends "#_"
      redirectUri: `${siteOrigin(req)}/api/connect/${network}/callback`,
      verifier,
    })
    await saveConnection(network, conn)
    return back(`connected=${network}`)
  } catch (e) {
    return back(`error=${encodeURIComponent((e as Error).message)}`)
  }
}
