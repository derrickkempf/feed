import type {PostPayload} from '@/lib/publish/types'
import {hashtag, planPosts} from '@/lib/publish/plan'

/**
 * YouTube has no API for image posts, so each post becomes a Short:
 * a vertical 1080×1920 video rendered in this browser tab, uploaded straight to YouTube.
 * Single image → a 6 s still with a slow push-in. Several → a slideshow, ~3.5 s each.
 */
const W = 1080
const H = 1920
const FPS = 30

function loadImage(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image()
    img.crossOrigin = 'anonymous' // Sanity's CDN allows it, so the canvas stays exportable
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('Could not load image for the Short'))
    img.src = `${url}?w=1440&fm=jpg&q=90`
  })
}

const pickMime = () =>
  ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m)) || ''

function draw(ctx: CanvasRenderingContext2D, img: HTMLImageElement, t: number, alpha: number) {
  const r = img.width / img.height
  ctx.globalAlpha = alpha
  // background: the same image, filling the frame, blurred and dimmed
  const cover = Math.max(W / img.width, H / img.height)
  ctx.filter = 'blur(48px) brightness(0.55)'
  ctx.drawImage(img, (W - img.width * cover) / 2, (H - img.height * cover) / 2, img.width * cover, img.height * cover)
  ctx.filter = 'none'
  // foreground: the whole image, with a slow push-in
  const zoom = 1 + 0.05 * t
  const fw = Math.min(W * 0.92, H * 0.8 * r) * zoom
  const fh = fw / r
  ctx.drawImage(img, (W - fw) / 2, (H - fh) / 2, fw, fh)
  ctx.globalAlpha = 1
}

export async function renderShort(urls: string[], onProgress?: (p: number) => void): Promise<Blob> {
  const images = await Promise.all(urls.map(loadImage))
  const per = images.length === 1 ? 6 : 3.5
  const fade = 0.5
  const total = per * images.length
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')!
  const stream = canvas.captureStream(FPS)
  const mimeType = pickMime()
  if (!mimeType) throw new Error('This browser cannot record video. Try Chrome or Safari.')
  const rec = new MediaRecorder(stream, {mimeType, videoBitsPerSecond: 8_000_000})
  const chunks: Blob[] = []
  rec.ondataavailable = (e) => e.data.size && chunks.push(e.data)
  const done = new Promise<void>((r) => (rec.onstop = () => r()))

  const frame = (elapsed: number) => {
    ctx.fillStyle = '#111'
    ctx.fillRect(0, 0, W, H)
    const i = Math.min(images.length - 1, Math.floor(elapsed / per))
    const local = elapsed - i * per
    draw(ctx, images[i], local / per, 1)
    if (i + 1 < images.length && local > per - fade) draw(ctx, images[i + 1], 0, (local - (per - fade)) / fade)
  }

  frame(0)
  rec.start(250)
  const start = performance.now()
  await new Promise<void>((resolve) => {
    // setInterval keeps ticking (slower) if the tab is hidden; rAF would stop
    const id = setInterval(() => {
      const elapsed = (performance.now() - start) / 1000
      if (elapsed >= total) {
        clearInterval(id)
        resolve()
        return
      }
      frame(elapsed)
      onProgress?.(elapsed / total)
    }, 1000 / FPS)
  })
  rec.stop()
  await done
  stream.getTracks().forEach((t) => t.stop())
  return new Blob(chunks, {type: mimeType.split(';')[0]})
}

async function upload(blob: Blob, token: string, meta: {title: string; description: string; tags: string[]}, onProgress?: (p: number) => void) {
  const init = await fetch('https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': blob.type,
      'X-Upload-Content-Length': String(blob.size),
    },
    body: JSON.stringify({
      snippet: {title: meta.title, description: meta.description, tags: meta.tags, categoryId: '22'},
      status: {privacyStatus: 'public', selfDeclaredMadeForKids: false},
    }),
  })
  if (!init.ok) {
    const e = await init.json().catch(() => null)
    throw new Error(`YouTube: ${e?.error?.message || init.status}`)
  }
  const location = init.headers.get('Location')
  if (!location) throw new Error('YouTube did not return an upload address')
  return new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('PUT', location)
    xhr.setRequestHeader('Authorization', `Bearer ${token}`)
    xhr.setRequestHeader('Content-Type', blob.type)
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress?.(e.loaded / e.total)
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(JSON.parse(xhr.responseText).id)
      else reject(new Error(`YouTube upload: ${xhr.status} ${xhr.responseText.slice(0, 200)}`))
    }
    xhr.onerror = () => reject(new Error('YouTube upload failed (network)'))
    xhr.send(blob)
  })
}

/** Render and upload. For "single" mode every image gets its own Short; otherwise one slideshow. */
export async function publishToYouTube(p: PostPayload, onStatus: (s: string) => void): Promise<string[]> {
  const res = await fetch('/api/publish/youtube/token')
  const {accessToken, error} = await res.json()
  if (!res.ok) throw new Error(error || 'YouTube is not connected')
  const posts = planPosts({...p, mode: p.mode === 'single' ? 'single' : 'carousel'}, 20, false)
  const people = p.people.map((x) => x.name).filter(Boolean)
  const links: string[] = []
  for (const [n, post] of posts.entries()) {
    const label = posts.length > 1 ? ` ${n + 1}/${posts.length}` : ''
    const blob = await renderShort(post.images.map((i) => i.url), (x) => onStatus(`Rendering Short${label} ${Math.round(x * 100)}%`))
    const firstLine = (post.text.split('\n')[0] || p.images[0].caption || 'New work').trim()
    const title = `${firstLine.slice(0, 88)}${firstLine.length > 88 ? '…' : ''} #Shorts`
    const description = [post.text, people.length ? `With ${people.join(', ')}` : '', p.tags.map(hashtag).join(' ')].filter(Boolean).join('\n\n')
    const id = await upload(blob, accessToken, {title, description: description.slice(0, 4900), tags: p.tags.slice(0, 15)}, (x) =>
      onStatus(`Uploading Short${label} ${Math.round(x * 100)}%`),
    )
    links.push(`https://youtube.com/shorts/${id}`)
  }
  return links
}
