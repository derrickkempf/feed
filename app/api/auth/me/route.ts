import {NextResponse, type NextRequest} from 'next/server'
import {isValidSession, SESSION_COOKIE} from '@/lib/server/session'
import {getAllConnections} from '@/lib/server/tokens'
import {isConfigured} from '@/lib/server/social'
import {NETWORKS} from '@/lib/publish/types'

export const dynamic = 'force-dynamic'

/** Who's looking: {owner:false} for visitors; for the owner, which networks are ready to post to. */
export async function GET(req: NextRequest) {
  if (!isValidSession(req.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.json({owner: false})
  const conns = await getAllConnections().catch(() => ({}) as Awaited<ReturnType<typeof getAllConnections>>)
  const networks = Object.fromEntries(
    NETWORKS.map((n) => {
      const c = conns[n]
      return [n, {configured: isConfigured(n), connected: Boolean(c), account: c ? c.account.handle || c.account.name : null}]
    }),
  )
  return NextResponse.json({owner: true, networks}, {headers: {'Cache-Control': 'no-store'}})
}
