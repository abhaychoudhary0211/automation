import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import {
  boardInoFilename,
  defaultLabBroker,
  downloadIno,
  generateBoardIno,
  type FirmwareBrokerConfig,
} from '@/lib/esp32Firmware'
import type { Device, Room } from '@/types'

const BROKER_KEY = 'nexus.firmwareBroker'

type Step = 1 | 2 | 3

function loadBroker(): FirmwareBrokerConfig {
  try {
    const raw = localStorage.getItem(BROKER_KEY)
    if (raw) return { ...defaultLabBroker(), ...JSON.parse(raw) }
  } catch {
    /* ignore */
  }
  return defaultLabBroker()
}

export function ZeroCodeWizard({
  rooms,
  devices,
}: {
  rooms: Room[]
  devices: Device[]
}) {
  const [step, setStep] = useState<Step>(1)
  const [roomId, setRoomId] = useState(rooms[0]?.id ?? '')
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [pins, setPins] = useState<Record<string, string>>({})
  const [broker, setBroker] = useState(loadBroker)
  const [wifiSsid, setWifiSsid] = useState('')
  const [wifiPass, setWifiPass] = useState('')
  const [error, setError] = useState<string | null>(null)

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

  function persistBroker(next: FirmwareBrokerConfig) {
    setBroker(next)
    localStorage.setItem(BROKER_KEY, JSON.stringify(next))
  }

  function goGpios() {
    setError(null)
    if (!selectedDevices.length) {
      setError('Select at least one device for this ESP board.')
      return
    }
    setPins((prev) => {
      const next = { ...prev }
      selectedDevices.forEach((d, i) => {
        if (!next[d.id]) next[d.id] = String(12 + i * 2) // 12, 14, … like Sinric sample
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
    if (!wifiSsid.trim()) {
      setError('Enter Wi‑Fi name.')
      return
    }
    try {
      const code = generateBoardIno({
        boardLabel: roomName,
        pins: selectedDevices.map((d) => ({
          device: d,
          relayPin: Number(pins[d.id]),
        })),
        broker,
        wifiSsid: wifiSsid.trim(),
        wifiPass,
      })
      downloadIno(boardInoFilename(roomName), code)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Generate failed')
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-500">
        Same flow as SinricPro Zero Code: pick devices → assign relay GPIOs → Wi‑Fi → download one{' '}
        <code className="rounded bg-ink-100 px-1">.ino</code> for the ESP. Uses your MQTT broker
        (lab PC or VPS), not Sinric cloud.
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
            <p className="text-sm text-ink-400">No devices in this room — add them on the Dashboard.</p>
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
          <p className="text-xs text-ink-400">Buttons on the ESP: none (app-only control), like Sinric “No button(s)”.</p>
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
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold uppercase tracking-wide text-ink-400">
              Wi‑Fi name
              <input
                className="mt-1 w-full rounded-xl border border-ink-200 px-3 py-2 text-sm font-normal normal-case text-ink-800"
                value={wifiSsid}
                onChange={(e) => setWifiSsid(e.target.value)}
                autoComplete="off"
              />
            </label>
            <label className="block text-xs font-semibold uppercase tracking-wide text-ink-400">
              Wi‑Fi password
              <input
                type="password"
                className="mt-1 w-full rounded-xl border border-ink-200 px-3 py-2 text-sm font-normal normal-case text-ink-800"
                value={wifiPass}
                onChange={(e) => setWifiPass(e.target.value)}
                autoComplete="off"
              />
            </label>
          </div>
          <p className="text-[11px] text-ink-400">
            Wi‑Fi is written only into the downloaded file — not stored on our servers.
          </p>

          <div className="grid gap-3 rounded-xl border border-ink-100 bg-ink-50/50 p-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold uppercase tracking-wide text-ink-400">
              MQTT broker host
              <input
                className="mt-1 w-full rounded-xl border border-ink-200 bg-white px-3 py-2 text-sm font-normal normal-case"
                value={broker.host}
                onChange={(e) => persistBroker({ ...broker, host: e.target.value.trim() })}
              />
            </label>
            <label className="block text-xs font-semibold uppercase tracking-wide text-ink-400">
              Port
              <input
                type="number"
                className="mt-1 w-full rounded-xl border border-ink-200 bg-white px-3 py-2 text-sm font-normal normal-case"
                value={broker.port}
                onChange={(e) =>
                  persistBroker({ ...broker, port: Number(e.target.value) || 1883 })
                }
              />
            </label>
            <label className="flex items-center gap-2 text-sm text-ink-700 sm:col-span-2">
              <input
                type="checkbox"
                checked={broker.useTls}
                onChange={(e) =>
                  persistBroker({
                    ...broker,
                    useTls: e.target.checked,
                    port: e.target.checked ? 8883 : 1883,
                  })
                }
              />
              Use TLS (VPS Mosquitto)
            </label>
            <label className="block text-xs font-semibold uppercase tracking-wide text-ink-400">
              MQTT user
              <input
                className="mt-1 w-full rounded-xl border border-ink-200 bg-white px-3 py-2 text-sm font-normal normal-case"
                value={broker.username}
                onChange={(e) => persistBroker({ ...broker, username: e.target.value })}
              />
            </label>
            <label className="block text-xs font-semibold uppercase tracking-wide text-ink-400">
              MQTT password
              <input
                type="password"
                className="mt-1 w-full rounded-xl border border-ink-200 bg-white px-3 py-2 text-sm font-normal normal-case"
                value={broker.password}
                onChange={(e) => persistBroker({ ...broker, password: e.target.value })}
              />
            </label>
          </div>

          <div className="flex justify-between gap-2">
            <Button type="button" variant="secondary" onClick={() => setStep(2)}>
              Back
            </Button>
            <Button type="button" onClick={handleDownload}>
              <Download className="h-4 w-4" /> Download
            </Button>
          </div>
        </div>
      )}

      {error && (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>
      )}
    </div>
  )
}
