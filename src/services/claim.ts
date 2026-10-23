import { apiFetch } from '@/lib/apiClient'
import type { Device, DeviceType } from '@/types'

export async function claimDevice(input: {
  deviceId: string
  claimSecret: string
  homeId: string
  roomId: string
  name?: string
  type?: DeviceType
}): Promise<Device> {
  const res = await apiFetch<{ device: Device }>('/api/devices/claim', {
    method: 'POST',
    json: input,
  })
  return res.device
}
