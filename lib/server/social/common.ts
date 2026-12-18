import 'server-only'
import type {Connection} from '../tokens'
import type {Network, PostPayload} from '@/lib/publish/types'

export type Provider = {
  net: Network
  /** Env vars this provider needs; it shows as "not set up" until they exist. */
  env: string[]
  usesPkce: boolean
  authorizeUrl(o: {redirectUri: string; state: string; challenge: string}): string
  exchange(o: {code: string; redirectUri: string; verifier: string}): Promise<Connection>
  /** Return a refreshed connection, or null if the token is still good. */
  refresh?(c: Connection): Promise<Connection | null>
  /** Post and return links to what was created. YouTube posts from the browser, so it has none. */
  publish?(c: Connection, p: PostPayload): Promise<string[]>
}

export const env = (name: string) => {
  const v = process.env[name]
  if (!v) throw new Error(`${name} is not set`)
  return v
}

/** fetch that throws a readable error with the API's own message. */
export async function api<T = any>(url: string, init: RequestInit & {label?: string} = {}): Promise<{data: T; res: Response}> {
  const res = await fetch(url, {...init, cache: 'no-store'})
  const text = await res.text()
  let data: any = null
  try {
    data = text ? JSON.parse(text) : null
  } catch {
    data = text
  }
  if (!res.ok) {
    const msg =
      data?.error?.message ||
      data?.error_description ||
      data?.detail ||
      data?.message ||
      data?.errors?.[0]?.message ||
      data?.title ||
      (typeof data === 'string' ? data.slice(0, 300) : JSON.stringify(data)?.slice(0, 300))
    throw new Error(`${init.label || new URL(url).hostname}: ${res.status} ${msg || res.statusText}`)
  }
  return {data: data as T, res}
}

export const form = (o: Record<string, string>) => new URLSearchParams(o)

/** Sanity CDN rendition as JPEG. Optionally crop to an aspect ratio range (Instagram needs 4:5 … 1.91:1). */
export function jpegUrl(img: {url: string; w: number; h: number}, width = 2048, ratio?: [number, number]) {
  const params = new URLSearchParams({fm: 'jpg', q: '90', w: String(Math.min(width, img.w))})
  if (ratio) {
    const r = img.w / img.h
    const target = Math.min(Math.max(r, ratio[0]), ratio[1])
    if (Math.abs(target - r) > 0.001) {
      const w = Math.min(width, img.w)
      params.set('w', String(w))
      params.set('h', String(Math.round(w / target)))
      params.set('fit', 'crop')
      params.set('crop', 'center')
    }
  }
  return `${img.url}?${params}`
}

export async function fetchImage(url: string) {
  const res = await fetch(url, {cache: 'no-store'})
  if (!res.ok) throw new Error(`Could not read image (${res.status})`)
  return Buffer.from(await res.arrayBuffer())
}

export const expiresAt = (seconds?: number) => (seconds ? Date.now() + seconds * 1000 : undefined)
