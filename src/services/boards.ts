import { apiFetch } from '@/lib/apiClient'
import type { ProvisionedBoard } from '@/lib/esp32Firmware'

export async function provisionBoard(input: {
  homeId: string
  deviceIds: string[]
  relayPins?: Record<string, number>
}): Promise<ProvisionedBoard> {
  const res = await apiFetch<{ board: ProvisionedBoard & { claimSecret?: string; mosquitto?: unknown } }>(
    '/api/boards/provision',
    { method: 'POST', json: input },
  )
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
  }
}
