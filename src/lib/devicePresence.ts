import type { Device } from '@/types'

/** Must match server/lib/devicePresence.ts — Online only with fresh MQTT lastSeenAt. */
export const DEVICE_STALE_MS = 90_000

export function isDeviceOnline(
  device: Pick<Device, 'status' | 'lastSeenAt'>,
  now = Date.now(),
): boolean {
  if (device.status !== 'online') return false
  const last = Number(device.lastSeenAt ?? 0)
  if (!Number.isFinite(last) || last <= 0) return false
  if (now - last > DEVICE_STALE_MS) return false
  return true
}
