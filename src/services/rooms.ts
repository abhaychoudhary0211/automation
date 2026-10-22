import { isDemoMode, isSecureApiEnabled } from '@/lib/config'
import { apiFetch } from '@/lib/apiClient'
import { demoStore } from './demoStore'
import type { Room } from '@/types'

type Unsubscribe = () => void

function poll(load: () => Promise<void>, ms = 8000): Unsubscribe {
  let cancelled = false
  const run = async () => {
    if (cancelled) return
    try {
      await load()
    } catch {
      /* ignore repeat errors */
    }
  }
  void run()
  const id = window.setInterval(() => void run(), ms)
  return () => {
    cancelled = true
    window.clearInterval(id)
  }
}

export function subscribeRooms(
  homeId: string,
  onData: (rooms: Room[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  if (isDemoMode) {
    onData(demoStore.listRooms(homeId))
    return () => undefined
  }

  if (!isSecureApiEnabled()) {
    onData([])
    return () => undefined
  }

  return poll(async () => {
    try {
      const res = await apiFetch<{ rooms: Room[] }>(`/api/rooms?homeId=${encodeURIComponent(homeId)}`)
      onData(res.rooms ?? [])
    } catch (e) {
      onError?.(e instanceof Error ? e : new Error('Failed to load rooms'))
    }
  })
}

export async function createRoom(homeId: string, name: string, order = 0): Promise<Room> {
  if (isDemoMode) {
    return demoStore.createRoom(homeId, name)
  }

  if (!isSecureApiEnabled()) {
    throw new Error('Secure API is not available')
  }

  const res = await apiFetch<{ room: Room }>(`/api/rooms?homeId=${encodeURIComponent(homeId)}`, {
    method: 'POST',
    json: { name, order },
  })
  return res.room
}
