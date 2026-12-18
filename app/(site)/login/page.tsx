import type {Metadata} from 'next'
import {redirect} from 'next/navigation'
import {isOwner} from '@/lib/server/session'
import {LoginForm} from './LoginForm'

export const metadata: Metadata = {title: 'Log in', robots: {index: false}}
export const dynamic = 'force-dynamic'

export default async function LoginPage() {
  if (await isOwner()) redirect('/')
  return (
    <main className="dk-page">
      <h1>Log in</h1>
      <LoginForm />
    </main>
  )
}
