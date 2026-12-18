/** Shared between the composer (browser) and the publish routes (server). */

export type Network = 'x' | 'instagram' | 'linkedin' | 'youtube'
export const NETWORKS: Network[] = ['x', 'instagram', 'linkedin', 'youtube']
export const NETWORK_LABEL: Record<Network | 'site', string> = {
  site: 'Site',
  x: 'X',
  instagram: 'Instagram',
  linkedin: 'LinkedIn',
  youtube: 'YouTube',
}

/** single: every image is its own post · carousel: one post, all images · thread: one post per image, chained */
export type PostMode = 'single' | 'carousel' | 'thread'

export type Person = {
  /** Display name, used on the site and LinkedIn */
  name: string
  x?: string
  instagram?: string
}

export type UploadedImage = {
  assetId: string
  url: string
  w: number
  h: number
  caption?: string
  takenAt?: string
}

export type PostPayload = {
  mode: PostMode
  text: string
  tags: string[]
  people: Person[]
  images: UploadedImage[]
  /** Local calendar day (YYYY-MM-DD) the site entry goes in */
  date: string
}

export type PublishResult = {ok: true; links: string[]; keys?: string[]; dayId?: string} | {ok: false; error: string}
