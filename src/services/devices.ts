import { isDemoMode, isSecureApiEnabled } from '@/lib/config'
import { apiFetch } from '@/lib/apiClient'
import { demoStore } from './demoStore'
import type { Device, DeviceState, DeviceType } from '@/types'

type Unsubscribe = () => void

function poll(load: () => Promise<void>, ms = 5000): Unsubscribe {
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

export function subscribeDevices(
  homeId: string,
  onData: (devices: Device[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  if (isDemoMode) {
    onData(demoStore.listDevices(homeId))
    return () => undefined
  }

  if (!isSecureApiEnabled()) {
    onData([])
    return () => undefined
  }

  return poll(async () => {
    try {
      const res = await apiFetch<{ devices: Device[] }>(
        `/api/devices?homeId=${encodeURIComponent(homeId)}`,
      )
      onData(res.devices ?? [])
    } catch (e) {
      onError?.(e instanceof Error ? e : new Error('Failed to load devices'))
    }
  })
}

export async function createDevice(
  homeId: string,
  data: { roomId: string; name: string; type: DeviceType; mqttTopic?: string },
): Promise<Device> {
  if (isDemoMode) {
    return demoStore.createDevice(homeId, data)
  }

  if (!isSecureApiEnabled()) {
    throw new Error('Secure API is not available')
  }

  const res = await apiFetch<{ device: Device }>(
    `/api/devices?homeId=${encodeURIComponent(homeId)}`,
    { method: 'POST', json: data },
  )
  return res.device
}

/**
 * Updates device state via authorized API (Admin SDK).
 * Also queues a deviceCommands doc for a future MQTT bridge — MQTT is not claimed working here.
 */
export async function updateDeviceState(
  _ownerId: string,
  device: Device,
  patch: Partial<DeviceState>,
): Promise<Device | null> {
  if (isDemoMode) {
    return demoStore.updateDeviceState(device.id, patch)
  }

  if (!isSecureApiEnabled()) {
    throw new Error('Secure API is not available')
  }

  // Use query id — nested /api/devices/:id 404s on some Vercel+Vite setups
  const res = await apiFetch<{ device: Device }>(
    `/api/devices?id=${encodeURIComponent(device.id)}`,
    {
      method: 'PATCH',
      json: { state: patch },
    },
  )
  return res.device
}

export async function clearBoardWifiCredentials(
  boardId: string,
  homeId: string,
): Promise<{ ok: boolean; status: string; message: string; commandId: string }> {
  if (isDemoMode) {
    throw new Error('Wi-Fi reset requires a provisioned physical board.')
  }

  if (!isSecureApiEnabled()) {
    throw new Error('Secure API is not available')
  }

  const cleanBoardId = boardId.trim()
  const cleanHomeId = homeId.trim()

  if (!/^nxb-[a-f0-9]{12}$/i.test(cleanBoardId)) {
    throw new Error('Invalid board ID')
  }
  if (!cleanHomeId) {
    throw new Error('Home ID is required')
  }

  return apiFetch<{
    ok: boolean
    status: string
    message: string
    commandId: string
  }>('/api/devices?resetBoardWifi=1', {
    method: 'POST',
    json: { boardId: cleanBoardId, homeId: cleanHomeId },
  })
}
