import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import {
  commercialDeviceId,
  deviceTopic,
  downloadNexusHomeLibraryZip,
  downloadZeroCodeZip,
  ESP_CHIP_OPTIONS,
  generateZeroCodeBundle,
  type EspChip,
} from '@/lib/esp32Firmware'
import type { Device, Room } from '@/types'

type Step = 1 | 2 | 3

export function ZeroCodeWizard({
  rooms,
  devices,
  initialDeviceIds = [],
  onDone,
}: {
  rooms: Room[]
  devices: Device[]
  initialDeviceIds?: string[]
  onDone?: () => void
}) {
  const seedDevice = devices.find((d) => initialDeviceIds.includes(d.id))
  const seedRoom = seedDevice?.roomId ?? rooms[0]?.id ?? ''

  const [step, setStep] = useState<Step>(1)
  const [roomId, setRoomId] = useState(seedRoom)
  const [deviceId, setDeviceId] = useState(seedDevice?.id ?? '')
  const [relayPin, setRelayPin] = useState('12')
  const [deviceMqttPass, setDeviceMqttPass] = useState('')
  const [apSsid, setApSsid] = useState('Nexus-Setup')
  const [apPass, setApPass] = useState('nexus1234')
  const [chip, setChip] = useState<EspChip>('esp32s3')
  const [error, setError] = useState<string | null>(null)

  const roomDevices = useMemo(
    () => devices.filter((d) => d.roomId === roomId),
    [devices, roomId],
  )

  const selected = roomDevices.find((d) => d.id === deviceId) ?? null
  const roomName = rooms.find((r) => r.id === roomId)?.name ?? 'Board'

  function goGpios() {
    setError(null)
    if (!selected) {
      setError('Select one device for this ESP (commercial ACL: one deviceId per board).')
      return
    }
    setStep(2)
  }

  function goDownload() {
    setError(null)
    const n = Number(relayPin)
    if (!Number.isInteger(n) || n < 0 || n > 39) {
      setError('Set a valid Relay GPIO (0–39).')
      return
    }
    setStep(3)
  }

  function handleDownload() {
    setError(null)
    if (!selected) {
      setError('Select a device first.')
      return
    }
    const name = apSsid.trim() || `Nexus-${commercialDeviceId(selected).slice(-6)}`
    const pass = apPass.length >= 8 ? apPass : 'nexus1234'
    if (apPass.length > 0 && apPass.length < 8) {
      setError('ESP hotspot password must be at least 8 characters (or leave blank for default).')
      return
    }
    if (!deviceMqttPass.trim()) {
      setError('Enter the per-device Mosquitto password (same as mosquitto_passwd for this DEVICE_ID).')
      return
    }
    try {
      const bundle = generateZeroCodeBundle({
        boardLabel: roomName,
        pins: [{ device: selected, relayPin: Number(relayPin) }],
        deviceMqttPass: deviceMqttPass.trim(),
        apSsid: name,
        apPass: pass,
        chip,
      })
      downloadZeroCodeZip(bundle)
      onDone?.()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Generate failed')
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-500">
        One ESP ↔ one device. Topics <code className="rounded bg-ink-100 px-1">devices/{'{id}'}/…</code>,
        MQTT user = device id. Install <strong>NexusHome</strong> once for TLS host/CA. SoftAP is
        Wi‑Fi only.
      </p>

      <ol className="flex flex-wrap gap-2 text-xs font-semibold">
        {(
          [
            [1, 'Device'],
            [2, 'GPIO'],
            [3, 'Download'],
          ] as const
        ).map(([n, label]) => (
          <li
            key={n}
            className={`rounded-full px-3 py-1 ${
              step === n ? 'bg-brand-700 text-white' : 'bg-ink-100 text-ink-500'
            }`}
          >
            {n}. {label}
          </li>
        ))}
      </ol>

      {step === 1 && (
        <div className="space-y-3">
          <label className="block text-xs font-semibold uppercase tracking-wide text-ink-400">
            Room
            <select
              className="mt-1 w-full rounded-xl border border-ink-200 bg-white px-3 py-2 text-sm font-normal normal-case text-ink-800"
              value={roomId}
              onChange={(e) => {
                setRoomId(e.target.value)
                setDeviceId('')
              }}
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          {roomDevices.length === 0 ? (
            <p className="text-sm text-ink-400">No devices in this room.</p>
          ) : (
            <ul className="space-y-2">
              {roomDevices.map((d) => (
                <li key={d.id}>
                  <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-ink-100 bg-ink-50/80 px-3 py-2 text-sm">
                    <input
                      type="radio"
                      name="zc-device"
                      checked={deviceId === d.id}
                      onChange={() => setDeviceId(d.id)}
                    />
                    <span className="font-semibold text-ink-800">{d.name}</span>
                    <span className="font-mono text-[11px] text-ink-400">{deviceTopic(d)}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <div className="flex justify-end">
            <Button type="button" onClick={goGpios}>
              Next
            </Button>
          </div>
        </div>
      )}

      {step === 2 && selected && (
        <div className="space-y-3">
          <p className="text-sm text-ink-600">
            <span className="font-semibold">{selected.name}</span> → relay GPIO
          </p>
          <label className="block text-xs font-semibold uppercase tracking-wide text-ink-400">
            Relay GPIO
            <input
              className="mt-1 w-full max-w-[160px] rounded-xl border border-ink-200 px-3 py-2 text-sm font-normal normal-case text-ink-800"
              value={relayPin}
              onChange={(e) => setRelayPin(e.target.value)}
              placeholder="12"
            />
          </label>
          <div className="flex justify-between gap-2">
            <Button type="button" variant="secondary" onClick={() => setStep(1)}>
              Back
            </Button>
            <Button type="button" onClick={goDownload}>
              Next
            </Button>
          </div>
        </div>
      )}

      {step === 3 && selected && (
        <div className="space-y-3">
          <p className="rounded-xl bg-brand-50/80 px-3 py-2 text-xs leading-relaxed text-brand-900">
            <strong>DEVICE_ID</strong> ={' '}
            <code className="rounded bg-white/80 px-1">{commercialDeviceId(selected)}</code>
            <br />
            Create Mosquitto user with that exact name (
            <code className="rounded bg-white/80 px-1">mosquitto_passwd -b</code>, not{' '}
            <code className="rounded bg-white/80 px-1">-c</code>). Use the same password below.
            Bridge stays <code className="rounded bg-white/80 px-1">nexus_bridge</code> on the
            server.
          </p>
          <fieldset className="space-y-2">
            <legend className="text-xs font-semibold uppercase tracking-wide text-ink-400">
              Your board
            </legend>
            <div className="flex flex-wrap gap-2">
              {ESP_CHIP_OPTIONS.map((opt) => (
                <label
                  key={opt.id}
                  className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-sm ${
                    chip === opt.id
                      ? 'border-brand-600 bg-brand-50 text-brand-900'
                      : 'border-ink-200 bg-white text-ink-700'
                  }`}
                >
                  <input
                    type="radio"
                    name="esp-chip"
                    checked={chip === opt.id}
                    onChange={() => setChip(opt.id)}
                  />
                  <span>
                    <span className="font-semibold">{opt.label}</span>
                    <span className="mt-0.5 block text-[11px] font-normal text-ink-400">
                      IDE: {opt.ideBoard}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block text-xs font-semibold uppercase tracking-wide text-ink-400">
            Device MQTT password
            <input
              type="password"
              className="mt-1 w-full rounded-xl border border-ink-200 px-3 py-2 text-sm font-normal normal-case text-ink-800"
              value={deviceMqttPass}
              onChange={(e) => setDeviceMqttPass(e.target.value)}
              placeholder="Per-device Mosquitto password"
              autoComplete="off"
            />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold uppercase tracking-wide text-ink-400">
              ESP hotspot name (SoftAP)
              <input
                className="mt-1 w-full rounded-xl border border-ink-200 px-3 py-2 text-sm font-normal normal-case text-ink-800"
                value={apSsid}
                onChange={(e) => setApSsid(e.target.value)}
                placeholder="Nexus-Setup"
                autoComplete="off"
              />
            </label>
            <label className="block text-xs font-semibold uppercase tracking-wide text-ink-400">
              ESP hotspot password (min 8)
              <input
                type="password"
                className="mt-1 w-full rounded-xl border border-ink-200 px-3 py-2 text-sm font-normal normal-case text-ink-800"
                value={apPass}
                onChange={(e) => setApPass(e.target.value)}
                placeholder="nexus1234"
                autoComplete="off"
              />
            </label>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <Button type="button" variant="secondary" onClick={() => setStep(2)}>
              Back
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={() => downloadNexusHomeLibraryZip()}>
                <Download className="h-4 w-4" /> Library
              </Button>
              <Button type="button" onClick={handleDownload}>
                <Download className="h-4 w-4" /> Sketch zip
              </Button>
            </div>
          </div>
        </div>
      )}

      {error && (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>
      )}
    </div>
  )
}
