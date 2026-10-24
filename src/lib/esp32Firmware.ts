import type { Device, Room } from '@/types'
import nexusHomeH from '../../firmware/arduino/NexusHome/src/NexusHome.h?raw'
import nexusCloudCpp from '../../firmware/arduino/NexusHome/src/NexusCloud.cpp?raw'
import nexusLibraryProps from '../../firmware/arduino/NexusHome/library.properties?raw'
import nexusLibraryReadme from '../../firmware/arduino/NexusHome/README.md?raw'
import { ESP32_S3_STATUS_LED, ESP32_S3_ZERO_STATUS_LED } from './esp32StatusLed.js'
import { generateZeroCodeBundle, type ZeroCodeBundle } from './esp32ZeroCodeBundle'

export { ESP32_S3_STATUS_LED, ESP32_S3_ZERO_STATUS_LED }
export { generateZeroCodeBundle }
export type { ZeroCodeBundle }

/** Browser-local bridge notes only — never MQTT login for ESP. */
export type FirmwareBrokerConfig = {
  host: string
  port: number
  useTls: boolean
  username: string
  password: string
}

export type ZeroCodeDevicePin = {
  device: Device
  relayPin: number
}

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

export type EspChip = 'esp32' | 'esp32s3'

export const ESP_CHIP_OPTIONS: { id: EspChip; label: string; ideBoard: string }[] = [
  { id: 'esp32', label: 'ESP32', ideBoard: 'ESP32 Dev Module' },
  {
    id: 'esp32s3',
    label: 'ESP32-S3 Dev Module',
    ideBoard: 'ESP32S3 Dev Module',
  },
]

export const defaultLabBroker = (): FirmwareBrokerConfig => ({
  host: 'mqtt.iamabhay0211.site',
  port: 8883,
  useTls: true,
  username: 'nexus_bridge',
  password: 'CHANGE_ME',
})

export const defaultVpsBroker = defaultLabBroker

/** Prefer stored mqttTopic (boards/… or devices/…). */
export function deviceTopic(device: Device): string {
  const t = device.mqttTopic?.trim()
  if (t) return t.replace(/\/(set|state|status)$/i, '')
  return `devices/${device.id}`
}

export function commercialDeviceId(device: Device): string {
  const t = deviceTopic(device)
  if (t.startsWith('boards/')) {
    const parts = t.split('/')
    return parts[2] || device.id
  }
  if (t.startsWith('devices/')) {
    return t.slice('devices/'.length).split('/')[0] || device.id
  }
  return device.id
}

/** @deprecated */
export function generateBoardIno(opts: {
  boardLabel: string
  board: ProvisionedBoard
  apSsid: string
  apPass: string
  chip?: EspChip
}): string {
  return generateZeroCodeBundle(opts).ino
}

export function downloadIno(filename: string, contents: string) {
  downloadBlob(filename.endsWith('.ino') ? filename : `${filename}.ino`, contents, 'text/x-arduino')
}

export function downloadZeroCodeZip(bundle: ZeroCodeBundle) {
  const files = [{ name: `${bundle.folderName}/${bundle.inoFileName}`, contents: bundle.ino }]
  downloadBlob(`${bundle.folderName}.zip`, buildStoreZip(files), 'application/zip')
}

export function downloadNexusHomeLibraryZip() {
  const files = [
    { name: 'NexusHome/library.properties', contents: String(nexusLibraryProps) },
    { name: 'NexusHome/README.md', contents: String(nexusLibraryReadme) },
    { name: 'NexusHome/src/NexusHome.h', contents: String(nexusHomeH) },
    { name: 'NexusHome/src/NexusCloud.cpp', contents: String(nexusCloudCpp) },
  ]
  downloadBlob('NexusHome.zip', buildStoreZip(files), 'application/zip')
}

export function inoFilename(device: Device, room?: Room | null) {
  const base = sanitizeFilename(room ? `${room.name}_${device.name}` : device.name)
  return `nexus_${base}.ino`
}

export function boardInoFilename(label: string, chip: EspChip = 'esp32') {
  return `${boardFolderName(label, chip)}.ino`
}

function boardFolderName(label: string, chip: EspChip = 'esp32') {
  const chipTag = chip === 'esp32s3' ? 'esp32s3' : 'esp32'
  return `nexus_${sanitizeFilename(label) || 'board'}_${chipTag}`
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

function downloadBlob(filename: string, contents: string | Uint8Array, mime: string) {
  const blob = new Blob([contents as BlobPart], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let i = 0; i < 256; i++) {
    let c = i
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[i] = c >>> 0
  }
  return t
})()

function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

function u16le(n: number) {
  const b = new Uint8Array(2)
  b[0] = n & 0xff
  b[1] = (n >>> 8) & 0xff
  return b
}

function u32le(n: number) {
  const b = new Uint8Array(4)
  b[0] = n & 0xff
  b[1] = (n >>> 8) & 0xff
  b[2] = (n >>> 16) & 0xff
  b[3] = (n >>> 24) & 0xff
  return b
}

function concatBytes(parts: Uint8Array[]) {
  const len = parts.reduce((a, p) => a + p.length, 0)
  const out = new Uint8Array(len)
  let o = 0
  for (const p of parts) {
    out.set(p, o)
    o += p.length
  }
  return out
}

function buildStoreZip(files: { name: string; contents: string }[]): Uint8Array {
  const enc = new TextEncoder()
  const locals: Uint8Array[] = []
  const centrals: Uint8Array[] = []
  let offset = 0
  for (const f of files) {
    const nameBytes = enc.encode(f.name)
    const data = enc.encode(f.contents)
    const crc = crc32(data)
    const local = concatBytes([
      u32le(0x04034b50),
      u16le(20),
      u16le(0),
      u16le(0),
      u16le(0),
      u16le(0),
      u32le(crc),
      u32le(data.length),
      u32le(data.length),
      u16le(nameBytes.length),
      u16le(0),
      nameBytes,
      data,
    ])
    const central = concatBytes([
      u32le(0x02014b50),
      u16le(20),
      u16le(20),
      u16le(0),
      u16le(0),
      u16le(0),
      u16le(0),
      u32le(crc),
      u32le(data.length),
      u32le(data.length),
      u16le(nameBytes.length),
      u16le(0),
      u16le(0),
      u16le(0),
      u16le(0),
      u32le(0),
      u32le(offset),
      nameBytes,
    ])
    locals.push(local)
    centrals.push(central)
    offset += local.length
  }
  const localDir = concatBytes(locals)
  const centralDir = concatBytes(centrals)
  const end = concatBytes([
    u32le(0x06054b50),
    u16le(0),
    u16le(0),
    u16le(files.length),
    u16le(files.length),
    u32le(centralDir.length),
    u32le(localDir.length),
    u16le(0),
  ])
  return concatBytes([localDir, centralDir, end])
}
