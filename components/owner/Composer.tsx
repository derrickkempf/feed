'use client'

import {useEffect, useMemo, useRef, useState} from 'react'
import {isImage, todayLocal, uploadImage} from '@/lib/client/prepare'
import {publishToYouTube} from '@/lib/client/youtube'
import {handle, hashtag, xLength} from '@/lib/publish/plan'
import {NETWORK_LABEL, NETWORKS, type Network, type Person, type PostMode, type PostPayload, type UploadedImage} from '@/lib/publish/types'

export type NetworkState = Record<Network, {configured: boolean; connected: boolean; account: string | null}>
type Channel = Network | 'site'
type Status = {state: 'idle' | 'working' | 'done' | 'error'; note?: string; links?: string[]}
type Draft = {id: string; file: File; preview: string; caption: string}

const CHANNELS: Channel[] = ['site', ...NETWORKS]
const LS_CHANNELS = 'dk-channels'
const LS_PEOPLE = 'dk-people'

const MODE_HELP: Record<PostMode, string> = {
  single: 'Each image is its own post everywhere.',
  carousel: 'One post with every image. X holds 4 per post and threads the rest; YouTube gets one slideshow Short.',
  thread: 'A chain on X, one image per post with each image’s caption. Instagram and LinkedIn get a carousel; YouTube gets a slideshow.',
}

const load = <T,>(k: string, fallback: T): T => {
  try {
    return JSON.parse(localStorage.getItem(k) || '') ?? fallback
  } catch {
    return fallback
  }
}

function ChipInput({
  values,
  onChange,
  placeholder,
  format = (v) => v,
  suggestions,
  onChipClick,
  activeChip,
}: {
  values: string[]
  onChange: (v: string[]) => void
  placeholder: string
  format?: (v: string) => string
  suggestions?: string[]
  onChipClick?: (v: string) => void
  activeChip?: string | null
}) {
  const [text, setText] = useState('')
  const listId = useMemo(() => `dl-sugg-${Math.random().toString(36).slice(2)}`, [])
  const add = (raw: string) => {
    const v = raw.trim().replace(/,$/, '')
    if (v && !values.includes(v)) onChange([...values, v])
    setText('')
  }
  return (
    <div className="dk-chips" onClick={(e) => (e.currentTarget.querySelector('input') as HTMLInputElement)?.focus()}>
      {values.map((v) => (
        <span key={v} className={`dk-chip ${activeChip === v ? 'is-active' : ''}`}>
          <button type="button" className="dk-chip-label" onClick={() => onChipClick?.(v)}>
            {format(v)}
          </button>
          <button type="button" className="dk-chip-x" aria-label={`Remove ${v}`} onClick={() => onChange(values.filter((x) => x !== v))}>
            ×
          </button>
        </span>
      ))}
      <input
        value={text}
        list={suggestions ? listId : undefined}
        placeholder={values.length ? '' : placeholder}
        onChange={(e) => (e.target.value.endsWith(',') ? add(e.target.value) : setText(e.target.value))}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            add(text)
          } else if (e.key === 'Backspace' && !text && values.length) onChange(values.slice(0, -1))
        }}
        onBlur={() => text && add(text)}
      />
      {suggestions && (
        <datalist id={listId}>
          {suggestions.filter((s) => !values.includes(s)).map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      )}
    </div>
  )
}

export function Composer({
  files: initialFiles,
  networks,
  onClose,
  onPublished,
}: {
  files: File[]
  networks: NetworkState
  onClose: () => void
  onPublished: () => void
}) {
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [text, setText] = useState('')
  const [mode, setMode] = useState<PostMode>('carousel')
  const [tags, setTags] = useState<string[]>([])
  const [peopleNames, setPeopleNames] = useState<string[]>([])
  const [directory, setDirectory] = useState<Record<string, Person>>({})
  const [editingPerson, setEditingPerson] = useState<string | null>(null)
  const [channels, setChannels] = useState<Channel[]>(['site'])
  const [status, setStatus] = useState<Partial<Record<Channel | 'upload', Status>>>({})
  const [phase, setPhase] = useState<'edit' | 'publishing' | 'finished'>('edit')
  const [error, setError] = useState('')
  const payloadRef = useRef<PostPayload | null>(null)
  const siteRef = useRef<{dayId: string; keys: string[]} | null>(null)
  const dragFrom = useRef<number | null>(null)
  const addInput = useRef<HTMLInputElement>(null)

  const ready = (c: Channel) => c === 'site' || (networks[c]?.configured && networks[c]?.connected)

  const addFiles = (files: File[]) => {
    const imgs = files.filter(isImage)
    if (!imgs.length) return
    setDrafts((d) => [
      ...d,
      ...imgs.map((file) => ({id: Math.random().toString(36).slice(2), file, preview: URL.createObjectURL(file), caption: ''})),
    ])
  }

  useEffect(() => {
    addFiles(initialFiles)
    // opened from the + button: go straight to the file picker
    if (!initialFiles.length) addInput.current?.click()
    setDirectory(load(LS_PEOPLE, {}))
    const saved = load<Channel[]>(LS_CHANNELS, ['site'])
    setChannels(saved.filter((c) => CHANNELS.includes(c)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => () => drafts.forEach((d) => URL.revokeObjectURL(d.preview)), []) // eslint-disable-line react-hooks/exhaustive-deps

  // Esc closes while editing; warn before leaving mid-publish
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && phase !== 'publishing' && onClose()
    const leave = (e: BeforeUnloadEvent) => phase === 'publishing' && e.preventDefault()
    window.addEventListener('keydown', key)
    window.addEventListener('beforeunload', leave)
    return () => {
      window.removeEventListener('keydown', key)
      window.removeEventListener('beforeunload', leave)
    }
  }, [phase, onClose])

  const people: Person[] = peopleNames.map((n) => {
    const known = directory[n]
    if (known) return known
    return n.startsWith('@') ? {name: n, x: n, instagram: n} : {name: n}
  })

  const updatePerson = (name: string, patch: Partial<Person>) => {
    const base = people.find((p) => p.name === name) || {name}
    const next = {...directory, [name]: {...base, ...patch}}
    setDirectory(next)
    localStorage.setItem(LS_PEOPLE, JSON.stringify(next))
  }

  const active = channels.filter(ready)
  const effectiveMode: PostMode = drafts.length > 1 ? mode : 'single'

  // characters X will count for the first post (text + mentions + hashtags)
  const xCount = useMemo(() => {
    const mentions = people.map((p) => handle(p.x)).filter(Boolean).map((h) => `@${h}`).join(' ')
    return xLength([text.trim(), mentions, tags.map(hashtag).join(' ')].filter(Boolean).join('\n\n'))
  }, [text, tags, people])

  const toggle = (c: Channel) => {
    const next = channels.includes(c) ? channels.filter((x) => x !== c) : [...channels, c]
    setChannels(next)
    localStorage.setItem(LS_CHANNELS, JSON.stringify(next))
  }

  const set = (c: Channel | 'upload', s: Status) => setStatus((cur) => ({...cur, [c]: s}))

  async function runChannel(c: Channel, payload: PostPayload): Promise<{network: string; url: string}[]> {
    set(c, {state: 'working', note: c === 'youtube' ? 'Preparing Short' : 'Posting'})
    try {
      let links: string[]
      if (c === 'youtube') {
        links = await publishToYouTube(payload, (note) => set(c, {state: 'working', note}))
      } else {
        const res = await fetch(`/api/publish/${c}`, {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify(payload),
        })
        const data = await res.json().catch(() => ({ok: false, error: `Failed (${res.status})`}))
        if (!data.ok) throw new Error(data.error)
        links = data.links
        if (c === 'site') siteRef.current = {dayId: data.dayId, keys: data.keys}
      }
      set(c, {state: 'done', links})
      return c === 'site' ? [] : links.slice(0, 1).map((url) => ({network: NETWORK_LABEL[c], url}))
    } catch (e) {
      set(c, {state: 'error', note: (e as Error).message})
      return []
    }
  }

  async function saveSyndication(links: {network: string; url: string}[]) {
    if (!siteRef.current || !links.length) return
    await fetch('/api/publish/site', {
      method: 'PATCH',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({...siteRef.current, links}),
    }).catch(() => null)
  }

  async function publish() {
    if (!drafts.length || !active.length) return
    setError('')
    setPhase('publishing')
    setStatus({})
    // 1. images → site storage (every network reads them from there)
    const uploaded: UploadedImage[] = []
    try {
      for (const [i, d] of drafts.entries()) {
        set('upload', {state: 'working', note: `Uploading image ${i + 1} of ${drafts.length}`})
        uploaded.push({...(await uploadImage(d.file)), caption: d.caption.trim() || undefined})
      }
      set('upload', {state: 'done', note: `${drafts.length} image${drafts.length > 1 ? 's' : ''} uploaded`})
    } catch (e) {
      set('upload', {state: 'error', note: (e as Error).message})
      setPhase('edit')
      setError((e as Error).message)
      return
    }
    const payload: PostPayload = {mode: effectiveMode, text, tags, people, images: uploaded, date: todayLocal()}
    payloadRef.current = payload
    // 2. site first (so the social links can be saved on it), everything else in parallel
    const sitePromise = active.includes('site') ? runChannel('site', payload) : Promise.resolve([])
    const results = await Promise.all([sitePromise, ...active.filter((c) => c !== 'site').map((c) => runChannel(c, payload))])
    await saveSyndication(results.flat())
    setPhase('finished')
    onPublished()
  }

  async function retry(c: Channel) {
    if (!payloadRef.current) return
    setPhase('publishing')
    const links = await runChannel(c, payloadRef.current)
    await saveSyndication(links)
    setPhase('finished')
    onPublished()
  }

  const move = (from: number, to: number) =>
    setDrafts((d) => {
      const next = [...d]
      const [it] = next.splice(from, 1)
      next.splice(to, 0, it)
      return next
    })

  const editing = phase === 'edit'

  return (
    <div className="dk-modal" role="dialog" aria-modal="true" aria-label="New post" onMouseDown={(e) => e.target === e.currentTarget && editing && onClose()}>
      <div
        className="dk-sheet"
        onDragOver={(e) => editing && Array.from(e.dataTransfer.types).includes('Files') && e.preventDefault()}
        onDrop={(e) => {
          if (!editing || !e.dataTransfer.files.length) return
          e.preventDefault()
          addFiles([...e.dataTransfer.files])
        }}
      >
        <header className="dk-sheet-head">
          <p className="dk-label">{phase === 'edit' ? 'New post' : phase === 'publishing' ? 'Publishing…' : 'Published'}</p>
          <button className="dk-x" aria-label="Close" disabled={phase === 'publishing'} onClick={onClose}>
            ×
          </button>
        </header>

        <div className="dk-thumbs">
          {drafts.map((d, i) => (
            <div
              key={d.id}
              className="dk-thumb"
              draggable={editing}
              onDragStart={(e) => {
                dragFrom.current = i
                e.dataTransfer.effectAllowed = 'move'
              }}
              onDragOver={(e) => dragFrom.current != null && e.preventDefault()}
              onDrop={(e) => {
                if (dragFrom.current == null) return
                e.preventDefault()
                e.stopPropagation()
                move(dragFrom.current, i)
                dragFrom.current = null
              }}
            >
              <img src={d.preview} alt="" />
              {drafts.length > 1 && <span className="dk-thumb-n">{i + 1}</span>}
              {editing && (
                <button className="dk-thumb-x" aria-label="Remove image" onClick={() => setDrafts(drafts.filter((x) => x.id !== d.id))}>
                  ×
                </button>
              )}
              <input
                className="dk-thumb-cap"
                placeholder="Caption / alt text"
                value={d.caption}
                disabled={!editing}
                onChange={(e) => setDrafts(drafts.map((x) => (x.id === d.id ? {...x, caption: e.target.value} : x)))}
              />
            </div>
          ))}
          {editing && drafts.length === 0 && (
            <button className="dk-empty" onClick={() => addInput.current?.click()}>
              <span>+</span>
              Choose images, or drop them here
            </button>
          )}
          {editing && drafts.length > 0 && (
            <button className="dk-thumb dk-thumb-add" onClick={() => addInput.current?.click()} aria-label="Add images">
              +
            </button>
          )}
          <input
            ref={addInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              addFiles([...(e.target.files || [])])
              e.target.value = ''
            }}
          />
        </div>

        {editing ? (
          <>
            <label className="dk-field">
              <span className="dk-label">Post</span>
              <textarea rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="Say something about it…" autoFocus />
              {channels.includes('x') && ready('x') && (
                <span className={`dk-count ${xCount > 280 ? 'is-over' : ''}`}>
                  X: {xCount}/280{xCount > 280 && ' · the text will be shortened on X'}
                </span>
              )}
            </label>

            {drafts.length > 1 && (
              <div className="dk-field">
                <span className="dk-label">Format</span>
                <div className="dk-seg" role="radiogroup">
                  {(['single', 'carousel', 'thread'] as PostMode[]).map((m) => (
                    <button key={m} role="radio" aria-checked={mode === m} className={mode === m ? 'is-on' : ''} onClick={() => setMode(m)}>
                      {m === 'single' ? 'Individual posts' : m === 'carousel' ? 'Carousel' : 'Thread'}
                    </button>
                  ))}
                </div>
                <p className="dk-help">{MODE_HELP[mode]}</p>
              </div>
            )}

            <div className="dk-field">
              <span className="dk-label">Tags</span>
              <ChipInput values={tags} onChange={setTags} placeholder="Type a tag, press Enter" format={(t) => `#${t.replace(/^#/, '')}`} />
            </div>

            <div className="dk-field">
              <span className="dk-label">People</span>
              <ChipInput
                values={peopleNames}
                onChange={(v) => {
                  setPeopleNames(v)
                  if (editingPerson && !v.includes(editingPerson)) setEditingPerson(null)
                }}
                placeholder="Name or @handle"
                suggestions={Object.keys(directory)}
                onChipClick={(n) => setEditingPerson(editingPerson === n ? null : n)}
                activeChip={editingPerson}
              />
              {editingPerson ? (
                <div className="dk-person">
                  {(['x', 'instagram'] as const).map((net) => (
                    <label key={net}>
                      <span>{NETWORK_LABEL[net]}</span>
                      <input
                        placeholder="@handle"
                        value={people.find((p) => p.name === editingPerson)?.[net] || ''}
                        onChange={(e) => updatePerson(editingPerson, {[net]: e.target.value})}
                      />
                    </label>
                  ))}
                  <p className="dk-help">Saved for next time. LinkedIn and YouTube list people by name.</p>
                </div>
              ) : (
                peopleNames.length > 0 && <p className="dk-help">Click a name to set their X and Instagram handles.</p>
              )}
            </div>

            <div className="dk-field">
              <span className="dk-label">Post to</span>
              <div className="dk-channels">
                {CHANNELS.map((c) =>
                  ready(c) ? (
                    <button key={c} className={`dk-pill ${channels.includes(c) ? 'is-on' : ''}`} aria-pressed={channels.includes(c)} onClick={() => toggle(c)}>
                      {NETWORK_LABEL[c]}
                      {c !== 'site' && networks[c]?.account && <em>{networks[c].account}</em>}
                    </button>
                  ) : (
                    <a key={c} className="dk-pill is-off" href="/connections">
                      {NETWORK_LABEL[c]} <em>connect</em>
                    </a>
                  ),
                )}
              </div>
              {channels.includes('youtube') && ready('youtube') && (
                <p className="dk-help">YouTube gets a vertical Short made from the images. It renders in this tab, so keep it open.</p>
              )}
            </div>

            {error && <p className="dk-error">{error}</p>}

            <footer className="dk-sheet-foot">
              <button className="dk-btn" disabled={!drafts.length || !active.length} onClick={publish}>
                Publish{active.length ? ` to ${active.length === 1 ? NETWORK_LABEL[active[0]] : `${active.length} places`}` : ''}
              </button>
            </footer>
          </>
        ) : (
          <>
            <ul className="dk-status">
              {(['upload', ...active] as const).map((c) => {
                const s = status[c] || {state: 'idle'}
                return (
                  <li key={c} className={`is-${s.state}`}>
                    <span className="dk-status-dot" aria-hidden />
                    <strong>{c === 'upload' ? 'Images' : NETWORK_LABEL[c]}</strong>
                    <span className="dk-status-note">
                      {s.state === 'idle' ? 'Waiting' : s.state === 'done' && c !== 'upload' ? 'Posted' : s.note}
                    </span>
                    {s.links?.map((l, i) => (
                      <a key={l + i} href={l} target="_blank" rel="noopener noreferrer">
                        View{s.links!.length > 1 ? ` ${i + 1}` : ''} ↗
                      </a>
                    ))}
                    {s.state === 'error' && c !== 'upload' && phase === 'finished' && (
                      <button className="dk-linkbtn" onClick={() => retry(c)}>
                        Retry
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
            <footer className="dk-sheet-foot">
              <button className="dk-btn" disabled={phase === 'publishing'} onClick={onClose}>
                {phase === 'publishing' ? 'Working…' : 'Done'}
              </button>
            </footer>
          </>
        )}
      </div>
    </div>
  )
}
