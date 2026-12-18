import {readCaptureDate} from '@/sanity/tools/archiveImport/core'
import type {UploadedImage} from '@/lib/publish/types'

/** Vercel caps request bodies at 4.5 MB; stay under it. */
const MAX_BYTES = 4 * 1024 * 1024
const MAX_EDGE = 4096

async function shrink(file: File): Promise<File> {
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(file)
  } catch {
    throw new Error(`${file.name} is over 4 MB and this browser can't resize it. Export it as a JPEG first.`)
  }
  const base = Math.min(1, MAX_EDGE / Math.max(bmp.width, bmp.height))
  const canvas = document.createElement('canvas')
  try {
    for (const step of [1, 0.8, 0.64, 0.5]) {
      canvas.width = Math.round(bmp.width * base * step)
      canvas.height = Math.round(bmp.height * base * step)
      canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
      for (const q of [0.92, 0.85, 0.78]) {
        const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', q))
        if (blob && blob.size <= MAX_BYTES) return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', {type: 'image/jpeg'})
      }
    }
  } finally {
    bmp.close()
  }
  throw new Error(`Could not shrink ${file.name}`)
}

/** Upload one image to the site's Sanity assets. Capture time comes from EXIF (read before any resize). */
export async function uploadImage(file: File): Promise<Omit<UploadedImage, 'caption'>> {
  const {takenAt, source} = await readCaptureDate(file)
  const body = new FormData()
  body.append('file', file.size > MAX_BYTES ? await shrink(file) : file)
  const res = await fetch('/api/upload', {method: 'POST', body})
  const data = await res.json().catch(() => ({error: `Upload failed (${res.status})`}))
  if (!res.ok) throw new Error(data.error || 'Upload failed')
  return {...data, takenAt: source === 'exif' ? takenAt.toISOString() : undefined}
}

export const isImage = (f: File) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|gif|avif|heic|heif|tiff?)$/i.test(f.name)

export const todayLocal = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
