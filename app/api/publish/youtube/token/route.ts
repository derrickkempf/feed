import {NextResponse, type NextRequest} from 'next/server'
import {guard} from '@/lib/server/session'
import {freshConnection} from '@/lib/server/social'

export const dynamic = 'force-dynamic'

/** Short-lived upload token for the owner's browser, which uploads the rendered Short directly to YouTube. */
export async function GET(req: NextRequest) {
  const denied = guard(req)
  if (denied) return denied
  try {
    const c = await freshConnection('youtube')
    return NextResponse.json({accessToken: c.accessToken, channelUrl: c.account.url}, {headers: {'Cache-Control': 'no-store'}})
  } catch (e) {
    return NextResponse.json({error: (e as Error).message}, {status: 400})
  }
}
