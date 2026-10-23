import { useEffect, useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import {
  defaultLabBroker,
  downloadNexusHomeLibraryZip,
  downloadZeroCodeZip,
  ESP_CHIP_OPTIONS,
  generateZeroCodeBundle,
  type EspChip,
  type FirmwareBrokerConfig,
} from '@/lib/esp32Firmware'
import type { Device, Room } from '@/types'

const BROKER_KEY = 'nexus.firmwareBroker'

type Step = 1 | 2 | 3

function loadBroker(): FirmwareBrokerConfig {
  const defaults = defaultLabBroker()
  try {
    const raw = localStorage.getItem(BROKER_KEY)
    if (raw) {
      const saved = JSON.parse(raw) as Partial<FirmwareBrokerConfig>
      // Host/port/TLS are product defaults — never take from account UI
      return {
        ...defaults,
        username: saved.username?.trim() || defaults.username,
        password: saved.password ?? defaults.password,
      }
    }
  } catch {
    /* ignore */
  }
  return defaults
}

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
  const seedRoom =
    devices.find((d) => initialDeviceIds.includes(d.id))?.roomId ?? rooms[0]?.id ?? ''

  const [step, setStep] = useState<Step>(1)
  const [roomId, setRoomId] = useState(seedRoom)
  const [selected, setSelected] = useState<Set<string>>(() => new Set(initialDeviceIds))
  const [pins, setPins] = useState<Record<string, string>>({})
  const [broker, setBroker] = useState(loadBroker)
  const [apSsid, setApSsid] = useState('Nexus-Setup')
  const [apPass, setApPass] = useState('nexus1234')
  const [chip, setChip] = useState<EspChip>('esp32')
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setBroker(loadBroker())
  }, [])

  const roomDevices = useMemo(
    () => devices.filter((d) => d.roomId === roomId),
    [devices, roomId],
  )

  const selectedDevices = useMemo(
    () => roomDevices.filter((d) => selected.has(d.id)),
    [roomDevices, selected],
  )

  const roomName = rooms.find((r) => r.id === roomId)?.name ?? 'Board'

  function toggleDevice(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function goGpios() {
    setError(null)
    if (!selectedDevices.length) {
      setError('Select at least one device for this ESP board.')
      return
    }
    setPins((prev) => {
      const next = { ...prev }
      // Defaults: ESP32 / S3 common free GPIOs 12, 14, 27, 26, 25…
      const defaults = [12, 14, 27, 26, 25, 33, 32, 4]
      selectedDevices.forEach((d, i) => {
        if (!next[d.id]) next[d.id] = String(defaults[i] ?? 12 + i)
      })
      return next
    })
    setStep(2)
  }

  function goDownload() {
    setError(null)
    for (const d of selectedDevices) {
      const n = Number(pins[d.id])
      if (!Number.isInteger(n) || n < 0 || n > 39) {
        setError(`Set a valid Relay GPIO for “${d.name}”.`)
        return
      }
    }
    const used = new Set<number>()
    for (const d of selectedDevices) {
      const n = Number(pins[d.id])
      if (used.has(n)) {
        setError(`GPIO ${n} is used twice — each relay needs its own pin.`)
        return
      }
      used.add(n)
    }
    setStep(3)
  }

  function handleDownload() {
    setError(null)
    const name = apSsid.trim() || 'Nexus-Setup'
    const pass = apPass.length >= 8 ? apPass : 'nexus1234'
    if (apPass.length > 0 && apPass.length < 8) {
      setError('ESP hotspot password must be at least 8 characters (or leave blank for default).')
      return
    }
    try {
      const bundle = generateZeroCodeBundle({
        boardLabel: roomName,
        pins: selectedDevices.map((d) => ({
          device: d,
          relayPin: Number(pins[d.id]),
        })),
        broker,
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
        Install the <strong>NexusHome</strong> library once, then download your sketch. The .ino only
        has <code className="rounded bg-ink-100 px-1">APP_KEY</code> /{' '}
        <code className="rounded bg-ink-100 px-1">APP_SECRET</code> and pins — cloud host/port live
        inside the library (not a sketch tab). SoftAP only asks for home Wi‑Fi.
      </p>

      <ol className="flex flex-wrap gap-2 text-xs font-semibold">
        {(
          [
            [1, 'Devices'],
            [2, 'GPIOs'],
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
            Room (one ESP board)
            <select
              className="mt-1 w-full rounded-xl border border-ink-200 bg-white px-3 py-2 text-sm font-normal normal-case text-ink-800"
              value={roomId}
              onChange={(e) => {
                setRoomId(e.target.value)
                setSelected(new Set())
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
                      type="checkbox"
                      checked={selected.has(d.id)}
                      onChange={() => toggleDevice(d.id)}
                    />
                    <span className="font-semibold text-ink-800">{d.name}</span>
                    <span className="capitalize text-ink-400">({d.type})</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-ink-400">Physical buttons on ESP: none (app control only).</p>
          <div className="flex justify-end">
            <Button type="button" onClick={goGpios}>
              Next
            </Button>
          </div>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-3">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-ink-400">
                <th className="pb-2 font-semibold">Device</th>
                <th className="pb-2 font-semibold">Relay GPIO</th>
              </tr>
            </thead>
            <tbody>
              {selectedDevices.map((d) => (
                <tr key={d.id} className="border-t border-ink-100">
                  <td className="py-2 font-medium text-ink-800">{d.name}</td>
                  <td className="py-2">
                    <input
                      className="w-full max-w-[140px] rounded-xl border border-ink-200 px-3 py-2"
                      placeholder="e.g. 12"
                      value={pins[d.id] ?? ''}
                      onChange={(e) => setPins((p) => ({ ...p, [d.id]: e.target.value }))}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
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

      {step === 3 && (
        <div className="space-y-3">
          <p className="rounded-xl bg-brand-50/80 px-3 py-2 text-xs leading-relaxed text-brand-900">
            <strong>How setup works</strong>
            <br />
            1. Flash ESP → it creates a hotspot (name/password below).
            <br />
            2. Phone joins that hotspot → browser{' '}
            <code className="rounded bg-white/80 px-1">http://192.168.4.1</code> (Nexus setup page
            on the ESP — phones can’t open the live website while on the hotspot).
            <br />
            3. Select your internet router SSID + password → <strong>Upload</strong>.
            <br />
            4. Phone back to home Wi‑Fi → open Nexus Home → toggle devices (MQTT → GPIO).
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
          <p className="rounded-xl bg-ink-50 px-3 py-2 text-xs text-ink-600">
            App Key from Credentials: <code>{broker.username}</code>. First time: download NexusHome
            library → Arduino → Sketch → Include Library → Add .ZIP Library.
          </p>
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
