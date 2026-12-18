'use client'

import {useCallback, useEffect, useState} from 'react'
import Link from 'next/link'
import {useRouter} from 'next/navigation'
import {Composer, type NetworkState} from './Composer'
import {isImage} from '@/lib/client/prepare'
import './owner.css'

/**
 * Only does anything for the logged-in owner: a big + button, drop-anywhere upload,
 * paste-to-post, and a small owner bar. Visitors get nothing (one tiny /api/auth/me request).
 */
export function OwnerLayer() {
  const router = useRouter()
  const [me, setMe] = useState<{owner: boolean; networks?: NetworkState} | null>(null)
  const [files, setFiles] = useState<File[] | null>(null)
  const [dragging, setDragging] = useState(false)

  const refreshMe = useCallback(() => {
    fetch('/api/auth/me', {cache: 'no-store'})
      .then((r) => r.json())
      .then(setMe)
      .catch(() => setMe({owner: false}))
  }, [])

  useEffect(refreshMe, [refreshMe])

  const owner = Boolean(me?.owner)
  const open = files !== null

  useEffect(() => {
    if (!owner || open) return
    let depth = 0
    const hasFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files')
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth++
      setDragging(true)
    }
    const over = (e: DragEvent) => hasFiles(e) && e.preventDefault()
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return
      depth = Math.max(0, depth - 1)
      if (!depth) setDragging(false)
    }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setDragging(false)
      const imgs = Array.from(e.dataTransfer?.files || []).filter(isImage)
      if (imgs.length) setFiles(imgs)
    }
    const paste = (e: ClipboardEvent) => {
      const el = document.activeElement
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return
      const imgs = Array.from(e.clipboardData?.files || []).filter(isImage)
      if (imgs.length) setFiles(imgs)
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragover', over)
    window.addEventListener('dragleave', leave)
    window.addEventListener('drop', drop)
    window.addEventListener('paste', paste)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragover', over)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('drop', drop)
      window.removeEventListener('paste', paste)
    }
  }, [owner, open])

  if (!owner || !me?.networks) return null

  const logout = async () => {
    await fetch('/api/auth/logout', {method: 'POST'})
    setMe({owner: false})
    router.refresh()
  }

  return (
    <>
      <div className="dk-ownerbar">
        <Link href="/connections">Connections</Link>
        <Link href="/studio">Studio</Link>
        <button onClick={logout}>Log out</button>
      </div>

      {!open && (
        <button className="dk-plus" aria-label="New post" title="New post (or drop images anywhere)" onClick={() => setFiles([])}>
          <svg viewBox="0 0 24 24" aria-hidden>
            <path d="M12 4v16M4 12h16" />
          </svg>
        </button>
      )}

      {dragging && (
        <div className="dk-drop" aria-hidden>
          <div className="dk-drop-box">
            <svg viewBox="0 0 24 24">
              <path d="M12 4v16M4 12h16" />
            </svg>
            <p>Drop to post</p>
          </div>
        </div>
      )}

      {open && (
        <Composer
          files={files}
          networks={me.networks}
          onClose={() => setFiles(null)}
          onPublished={() => {
            router.refresh()
          }}
        />
      )}
    </>
  )
}
