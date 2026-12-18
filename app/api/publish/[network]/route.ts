import {NextResponse, type NextRequest} from 'next/server'
import {guard} from '@/lib/server/session'
import {freshConnection, isNetwork, providers} from '@/lib/server/social'
import type {PostPayload} from '@/lib/publish/types'

export const maxDuration = 120

/** POST /api/publish/{x|instagram|linkedin} with the composer payload. */
export async function POST(req: NextRequest, {params}: {params: Promise<{network: string}>}) {
  const denied = guard(req)
  if (denied) return denied
  const {network} = await params
  if (!isNetwork(network) || !providers[network].publish) {
    return NextResponse.json({ok: false, error: 'Unknown network'}, {status: 404})
  }
  const payload = (await req.json()) as PostPayload
  if (!payload.images?.length) return NextResponse.json({ok: false, error: 'No images'}, {status: 400})
  try {
    const conn = await freshConnection(network)
    const links = await providers[network].publish!(conn, payload)
    return NextResponse.json({ok: true, links})
  } catch (e) {
    return NextResponse.json({ok: false, error: (e as Error).message}, {status: 502})
  }
}
