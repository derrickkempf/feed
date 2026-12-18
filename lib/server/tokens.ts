import 'server-only'
import {createCipheriv, createDecipheriv, createHash, randomBytes} from 'node:crypto'
import {writeClient} from './sanityWrite'
import type {Network} from '@/lib/publish/types'

/**
 * Connected-account tokens, stored in one Sanity document.
 *
 * The id has a dot in it ("secrets.social"), which keeps it out of public reads even on a public
 * dataset, and every value is AES-256-GCM encrypted with a key derived from SESSION_SECRET.
 */
const DOC_ID = 'secrets.social'

export type Connection = {
  accessToken: string
  refreshToken?: string
  /** ms since epoch */
  expiresAt?: number
  account: {id: string; name?: string; handle?: string; url?: string}
  connectedAt: number
}

const key = () => createHash('sha256').update(`${process.env.SESSION_SECRET}:social-tokens`).digest()

function encrypt(data: unknown) {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(), iv)
  const body = Buffer.concat([c.update(JSON.stringify(data), 'utf8'), c.final()])
  return [iv, c.getAuthTag(), body].map((b) => b.toString('base64url')).join('.')
}

function decrypt<T>(value: string): T | null {
  try {
    const [iv, tag, body] = value.split('.').map((s) => Buffer.from(s, 'base64url'))
    const d = createDecipheriv('aes-256-gcm', key(), iv)
    d.setAuthTag(tag)
    return JSON.parse(Buffer.concat([d.update(body), d.final()]).toString('utf8'))
  } catch {
    return null
  }
}

export async function getConnection(net: Network): Promise<Connection | null> {
  const doc = await writeClient().getDocument<Record<string, string>>(DOC_ID)
  const v = doc?.[net]
  return v ? decrypt<Connection>(v) : null
}

export async function getAllConnections() {
  const doc = await writeClient().getDocument<Record<string, string>>(DOC_ID)
  const out: Partial<Record<Network, Connection>> = {}
  for (const net of ['x', 'instagram', 'linkedin', 'youtube'] as Network[]) {
    const c = doc?.[net] ? decrypt<Connection>(doc[net]) : null
    if (c) out[net] = c
  }
  return out
}

export async function saveConnection(net: Network, conn: Connection) {
  const c = writeClient()
  await c.createIfNotExists({_id: DOC_ID, _type: 'socialSecrets'})
  await c.patch(DOC_ID).set({[net]: encrypt(conn)}).commit()
}

export async function removeConnection(net: Network) {
  await writeClient().patch(DOC_ID).unset([net]).commit().catch(() => null)
}
