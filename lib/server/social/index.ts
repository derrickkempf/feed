import 'server-only'
import type {Network} from '@/lib/publish/types'
import {getConnection, saveConnection, type Connection} from '../tokens'
import type {Provider} from './common'
import {x} from './x'
import {instagram} from './instagram'
import {linkedin} from './linkedin'
import {youtube} from './youtube'

export const providers: Record<Network, Provider> = {x, instagram, linkedin, youtube}

export const isNetwork = (s: string): s is Network => s in providers

export const isConfigured = (net: Network) => providers[net].env.every((k) => Boolean(process.env[k]))

/** Stored connection with a fresh token (refreshed and saved when close to expiry). */
export async function freshConnection(net: Network): Promise<Connection> {
  const c = await getConnection(net)
  if (!c) throw new Error(`${net} is not connected`)
  const p = providers[net]
  const next = p.refresh ? await p.refresh(c) : null
  if (next) {
    await saveConnection(net, next)
    return next
  }
  if (c.expiresAt && c.expiresAt < Date.now()) throw new Error(`${net} login expired. Reconnect it on the Connections page.`)
  return c
}
