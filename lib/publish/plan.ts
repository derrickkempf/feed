import type {Person, PostPayload, UploadedImage} from './types'

/** One post on one network. `reply` = chain it under the previous post (threads). */
export type PlannedPost = {text: string; images: UploadedImage[]; reply: boolean; decorate: boolean}

const join = (...parts: (string | undefined)[]) => parts.map((p) => p?.trim()).filter(Boolean).join('\n\n')

/**
 * Turn the composer's choices into the posts a network should make.
 * maxImages: most images one post can hold on that network.
 * threads: whether the network can chain posts (X can; Instagram and LinkedIn fall back to a carousel).
 */
export function planPosts(p: PostPayload, maxImages: number, threads: boolean): PlannedPost[] {
  const imgs = p.images
  if (p.mode === 'single') {
    return imgs.map((img) => ({text: join(p.text, img.caption), images: [img], reply: false, decorate: true}))
  }
  if (p.mode === 'thread' && threads) {
    return imgs.map((img, i) => ({
      text: i === 0 ? join(p.text, img.caption) : (img.caption || '').trim(),
      images: [img],
      reply: i > 0,
      decorate: i === 0,
    }))
  }
  // carousel (or a thread on a network without threads): as few posts as possible
  const out: PlannedPost[] = []
  for (let i = 0; i < imgs.length; i += maxImages) {
    const first = i === 0
    out.push({text: first ? p.text.trim() : '', images: imgs.slice(i, i + maxImages), reply: !first && threads, decorate: first})
  }
  return out
}

export const hashtag = (t: string) => `#${t.replace(/^#/, '').replace(/[^\p{L}\p{N}_]/gu, '')}`
export const handle = (h?: string) => (h ? h.replace(/^@/, '').trim() : '')

/** Text plus hashtags and @mentions, for networks that use plain text (X, YouTube). */
export function withExtras(text: string, tags: string[], people: Person[], net: 'x' | 'instagram') {
  const mentions = people.map((p) => (handle(p[net]) ? `@${handle(p[net])}` : '')).filter(Boolean)
  const tagLine = tags.map(hashtag).filter((t) => t.length > 1)
  return join(text, mentions.join(' '), tagLine.join(' '))
}

/** X counts most Latin text as 1 and CJK / emoji as 2; URLs are always 23. */
export function xLength(text: string) {
  let n = 0
  const noUrls = text.replace(/https?:\/\/\S+/g, () => {
    n += 23
    return ''
  })
  for (const ch of noUrls) {
    const c = ch.codePointAt(0)!
    n += c <= 4351 || (c >= 8192 && c <= 8205) || (c >= 8208 && c <= 8223) || (c >= 8242 && c <= 8247) ? 1 : 2
  }
  return n
}

/** Trim the body (not the tags/mentions) so the whole post fits in `limit`. */
export function fitX(text: string, extras: string, limit = 280) {
  const full = join(text, extras)
  if (xLength(full) <= limit) return full
  let body = text
  while (body && xLength(join(body + '…', extras)) > limit) body = Array.from(body).slice(0, -1).join('')
  // prefer ending on a whole word
  const cut = body.search(/\s\S*$/)
  if (cut > body.length * 0.7) body = body.slice(0, cut)
  return join(body.trimEnd() + '…', extras)
}
