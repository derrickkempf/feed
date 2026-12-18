import 'server-only'
import {createClient, type SanityClient} from '@sanity/client'
import {apiVersion, dataset, projectId} from '@/sanity/env'

let client: SanityClient | null = null

/** Sanity client with write access (SANITY_WRITE_TOKEN, Editor role). Server only. */
export function writeClient() {
  if (client) return client
  const token = process.env.SANITY_WRITE_TOKEN
  if (!projectId || !token) throw new Error('NEXT_PUBLIC_SANITY_PROJECT_ID and SANITY_WRITE_TOKEN must be set')
  client = createClient({projectId, dataset, apiVersion, token, useCdn: false, perspective: 'raw'})
  return client
}
