/** ESP is online only with a fresh MQTT heartbeat (status topic / state). */
export const DEVICE_STALE_MS = 90_000

export function effectiveDeviceStatus(
  data: { status?: unknown; lastSeenAt?: unknown },
  now = Date.now(),
): 'online' | 'offline' {
  if (String(data.status ?? '') !== 'online') return 'offline'
  const last = Number(data.lastSeenAt ?? 0)
  if (!Number.isFinite(last) || last <= 0) return 'offline'
  if (now - last > DEVICE_STALE_MS) return 'offline'
  return 'online'
}
