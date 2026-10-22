import { isDemoMode, isSecureApiEnabled } from '@/lib/config'
import { apiFetch } from '@/lib/apiClient'
import { demoStore, seedDemoIfEmpty } from './demoStore'
import type { Home } from '@/types'

type Unsubscribe = () => void

function poll(load: () => Promise<void>, ms = 8000): Unsubscribe {
  let cancelled = false
  const run = async () => {
    if (cancelled) return
    try {
      await load()
    } catch {
      /* surfaced by caller via onError on first load */
    }
  }
  void run()
  const id = window.setInterval(() => void run(), ms)
  return () => {
    cancelled = true
    window.clearInterval(id)
  }
}

export function subscribeHomes(
  ownerId: string,
  onData: (homes: Home[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  if (isDemoMode) {
    seedDemoIfEmpty(ownerId)
    onData(demoStore.listHomes(ownerId))
    return () => undefined
  }

  if (!isSecureApiEnabled()) {
    onData([])
    onError?.(
      new Error(
        'Firebase web config or Clerk is missing. Set VITE_FIREBASE_* and VITE_CLERK_PUBLISHABLE_KEY, or enable VITE_DEMO_MODE=true.',
      ),
    )
    return () => undefined
  }

  return poll(async () => {
    try {
      const res = await apiFetch<{ homes: Home[] }>('/api/homes')
      onData(res.homes ?? [])
    } catch (e) {
      onError?.(e instanceof Error ? e : new Error('Failed to load homes'))
      throw e
    }
  })
}

export async function createHome(
  _ownerId: string,
  data: Pick<Home, 'name' | 'timezone' | 'locationLabel'>,
): Promise<Home> {
  if (isDemoMode) {
    return demoStore.createHome(_ownerId, data)
  }

  if (!isSecureApiEnabled()) {
    throw new Error('Secure API is not available. Check Clerk + Firebase client config, or use demo mode.')
  }

  const res = await apiFetch<{ home: Home }>('/api/homes', {
    method: 'POST',
    json: data,
  })
  return res.home
}
