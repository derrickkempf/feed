'use client'

import {useState} from 'react'

export function LoginForm() {
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true)
        setError('')
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({password}),
        })
        if (res.ok) {
          window.location.href = '/' // full load so the owner tools appear
          return
        }
        setError((await res.json().catch(() => null))?.error || 'Could not log in')
        setBusy(false)
      }}
    >
      <div className="dk-login">
        <input type="password" autoComplete="current-password" placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus />
        <button className="dk-btn" disabled={busy || !password}>
          {busy ? '…' : 'Enter'}
        </button>
      </div>
      {error && <p className="dk-error" style={{marginTop: 12}}>{error}</p>}
    </form>
  )
}
