'use client'

import {useRouter} from 'next/navigation'

export function DisconnectButton({network}: {network: string}) {
  const router = useRouter()
  return (
    <button
      className="dk-linkbtn"
      onClick={async () => {
        if (!confirm('Disconnect this account?')) return
        await fetch(`/api/connect/${network}`, {method: 'DELETE'})
        router.refresh()
      }}
    >
      Disconnect
    </button>
  )
}
