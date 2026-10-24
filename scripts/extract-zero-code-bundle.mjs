import { readFileSync, writeFileSync } from 'node:fs'

const src = readFileSync('src/lib/esp32Firmware.ts', 'utf8')
const start = src.indexOf('export type ZeroCodeBundle')
const end = src.indexOf('/** @deprecated */')
if (start < 0 || end < 0) throw new Error('markers not found')
const chunk = src.slice(start, end)

const out = `import { buildStatusLedFragments } from './esp32StatusLed.js'

export type EspChip = 'esp32' | 'esp32s3'

/** Result of POST /api/devices?provisionBoard=1 (mqttPassword shown once). */
export type ProvisionedBoard = {
  boardId: string
  mqttUsername: string
  mqttPassword: string
  boardStatusTopic: string
  relays: {
    switchId: string
    name: string
    type: string
    relayPin: number
    mqttTopic: string
  }[]
  mosquitto?: { note?: string; autoProvisioned?: boolean }
}

${chunk}
function boardFolderName(label: string, chip: EspChip = 'esp32') {
  const chipTag = chip === 'esp32s3' ? 'esp32s3' : 'esp32'
  return \`nexus_\${sanitizeFilename(label) || 'board'}_\${chipTag}\`
}

function sanitizeFilename(name: string) {
  return (
    name
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 40) || 'device'
  )
}

function escapeC(value: string) {
  return value.replace(/\\\\/g, '\\\\\\\\').replace(/"/g, '\\\\"')
}
`.replace(
  "return value.replace(/\\\\/g, '\\\\\\\\').replace(/\"/g, '\\\\\"')",
  String.raw`return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"')`,
)

writeFileSync('src/lib/esp32ZeroCodeBundle.ts', out)
console.log('wrote src/lib/esp32ZeroCodeBundle.ts', out.length)
