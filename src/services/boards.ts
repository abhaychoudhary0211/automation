import { apiFetch } from '@/lib/apiClient'
import type { ProvisionedBoard } from '@/lib/esp32Firmware'

export async function provisionBoard(input: {
  homeId: string
  deviceIds: string[]
  relayPins?: Record<string, number>
}): Promise<ProvisionedBoard> {
  // Query flag — nested /api/boards/… 404s on some Vercel+Vite setups (same as devices PATCH)
  const res = await apiFetch<{
    board: ProvisionedBoard & {
      claimSecret?: string
      mosquitto?: { note?: string; autoProvisioned?: boolean }
    }
  }>('/api/devices?provisionBoard=1', { method: 'POST', json: input })
  const b = res.board
  if (!b?.boardId || !b.mqttPassword || !b.relays?.length) {
    throw new Error('Invalid board provision response')
  }
  return {
    boardId: b.boardId,
    mqttUsername: b.mqttUsername || b.boardId,
    mqttPassword: b.mqttPassword,
    boardStatusTopic: b.boardStatusTopic || `boards/${b.boardId}/status`,
    relays: b.relays,
    mosquitto: b.mosquitto,
  }
}
