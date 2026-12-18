import type {Metadata} from 'next'
import {redirect} from 'next/navigation'
import {isOwner} from '@/lib/server/session'
import {getAllConnections} from '@/lib/server/tokens'
import {isConfigured, providers} from '@/lib/server/social'
import {NETWORK_LABEL, NETWORKS} from '@/lib/publish/types'
import {DisconnectButton} from './DisconnectButton'

export const metadata: Metadata = {title: 'Connections', robots: {index: false}}
export const dynamic = 'force-dynamic'

const fmt = (ms?: number) => (ms ? new Date(ms).toLocaleDateString('en-US', {month: 'short', day: 'numeric', year: 'numeric'}) : '')

export default async function ConnectionsPage({searchParams}: {searchParams: Promise<{error?: string; connected?: string}>}) {
  if (!(await isOwner())) redirect('/login')
  const sp = await searchParams
  let conns: Awaited<ReturnType<typeof getAllConnections>> = {}
  let storeError = ''
  try {
    conns = await getAllConnections()
  } catch (e) {
    storeError = (e as Error).message
  }
  return (
    <main className="dk-page">
      <h1>Connections</h1>
      {sp.connected && <p className="dk-banner">{NETWORK_LABEL[sp.connected as keyof typeof NETWORK_LABEL] || sp.connected} connected.</p>}
      {sp.error && <p className="dk-banner is-error">{sp.error}</p>}
      {storeError && <p className="dk-banner is-error">{storeError}</p>}
      <ul className="dk-conns">
        {NETWORKS.map((n) => {
          const c = conns[n]
          const ready = isConfigured(n)
          return (
            <li key={n}>
              <strong>{NETWORK_LABEL[n]}</strong>
              <span>
                {!ready
                  ? `Not set up: add ${providers[n].env.join(' and ')}`
                  : c
                    ? `${c.account.handle || c.account.name || 'Connected'}${c.expiresAt ? ` · login good until ${fmt(c.expiresAt)}` : ''}`
                    : 'Not connected'}
              </span>
              {ready && (
                <a className={`dk-btn ${c ? 'is-ghost' : ''}`} href={`/api/connect/${n}`}>
                  {c ? 'Reconnect' : 'Connect'}
                </a>
              )}
              {c && <DisconnectButton network={n} />}
            </li>
          )
        })}
      </ul>
      <p className="dk-help" style={{marginTop: 18}}>
        Logins are stored encrypted. X, YouTube and Instagram renew themselves; LinkedIn asks you to reconnect about every 60 days.
      </p>
    </main>
  )
}
