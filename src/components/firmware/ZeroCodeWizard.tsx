import { useMemo, useState } from 'react'
import { Download } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import {
  deviceTopic,
  downloadNexusHomeLibraryZip,
  downloadZeroCodeZip,
  ESP_CHIP_OPTIONS,
  generateZeroCodeBundle,
  type EspChip,
} from '@/lib/esp32Firmware'
import { provisionBoard } from '@/services/boards'
import { formatErrorMessage } from '@/lib/apiClient'
import type { Device, Room } from '@/types'

type Step = 1 | 2 | 3

export function ZeroCodeWizard({
  rooms,
  devices,
  homeId,
  initialDeviceIds = [],
  onDone,
}: {
  rooms: Room[]
  devices: Device[]
  homeId: string
  initialDeviceIds?: string[]
  onDone?: () => void
}) {
  const seedRoom =
    devices.find((d) => initialDeviceIds.includes(d.id))?.roomId ?? rooms[0]?.id ?? ''

  const [step, setStep] = useState<Step>(1)
  const [roomId, setRoomId] = useState(seedRoom)
  const [selected, setSelected] = useState<Set<string>>(() => new Set(initialDeviceIds))
  const [pins, setPins] = useState<Record<string, string>>({})
  const [apSsid, setApSsid] = useState('Nexus-Setup')
  const [apPass, setApPass] = useState('nexus1234')
  const [chip, setChip] = useState<EspChip>('esp32s3')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [mosquittoHint, setMosquittoHint] = useState<string | null>(null)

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
      setError('Select at least one switch for this ESP board.')
      return
    }
    setPins((prev) => {
      const next = { ...prev }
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
    const used = new Set<number>()
    for (const d of selectedDevices) {
      const n = Number(pins[d.id])
      if (!Number.isInteger(n) || n < 0 || n > 39) {
        setError(`Set a valid Relay GPIO for “${d.name}”.`)
        return
      }
      if (used.has(n)) {
        setError(`GPIO ${n} is used twice.`)
        return
      }
      used.add(n)
    }
    setStep(3)
  }

  async function handleDownload() {
    setError(null)
    setMosquittoHint(null)
    const name = apSsid.trim() || 'Nexus-Setup'
    const pass = apPass.length >= 8 ? apPass : 'nexus1234'
    if (apPass.length > 0 && apPass.length < 8) {
      setError('ESP hotspot password must be at least 8 characters (or leave blank).')
      return
    }
    if (!homeId) {
      setError('No home selected.')
      return
    }
    setBusy(true)
    try {
      const relayPins: Record<string, number> = {}
      for (const d of selectedDevices) relayPins[d.id] = Number(pins[d.id])

      const board = await provisionBoard({
        homeId,
        deviceIds: selectedDevices.map((d) => d.id),
        relayPins,
      })

      setMosquittoHint(
        board.mosquitto?.autoProvisioned
          ? `Board ${board.boardId} registered on Mosquitto automatically. Flash the sketch — SoftAP for Wi‑Fi only.`
          : `Board ${board.boardId} provisioned. Flash the sketch with the embedded MQTT password.`,
      )

      const bundle = generateZeroCodeBundle({
        boardLabel: roomName,
        board,
        apSsid: name,
        apPass: pass,
        chip,
      })
      downloadZeroCodeZip(bundle)
      onDone?.()
    } catch (e) {
      setError(formatErrorMessage(e, 'Provision / download failed'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-500">
        Select switches → GPIOs → download. The app provisions a unique <strong>board</strong> MQTT
        user (not your Clerk / platform login). One ESP can drive multiple relays; each keeps its
        switch id under <code className="rounded bg-ink-100 px-1">boards/{'{boardId}'}/{'{switchId}'}</code>.
      </p>

      <ol className="flex flex-wrap gap-2 text-xs font-semibold">
        {(
          [
            [1, 'Switches'],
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
            Room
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
                    <span className="font-mono text-[10px] text-ink-400">{deviceTopic(d)}</span>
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

      {step === 2 && (
        <div className="space-y-3">
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-ink-400">
                <th className="pb-2 font-semibold">Switch</th>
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
            Download sketch &amp; upload to your board.
          </p>
          {chip === 'esp32s3' && (
            <p className="rounded-xl border border-ink-100 bg-ink-50/80 px-3 py-2 text-xs leading-relaxed text-ink-700">
              <strong>ESP32-S3-Zero:</strong> sketch drives the onboard WS2812 on GPIO21 (
              <code>NEO_RGB</code>, not GRB). Install Library Manager →{' '}
              <strong>Adafruit NeoPixel</strong>. LED: color cycle while SoftAP / joining Wi‑Fi;
              solid green when Wi‑Fi + MQTT are up; solid red on Wi‑Fi or MQTT failure. Uses{' '}
              <code>millis()</code> only (non-blocking).
            </p>
          )}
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
                  <span className="font-semibold">{opt.label}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-xs font-semibold uppercase tracking-wide text-ink-400">
              SoftAP name
              <input
                className="mt-1 w-full rounded-xl border border-ink-200 px-3 py-2 text-sm font-normal normal-case text-ink-800"
                value={apSsid}
                onChange={(e) => setApSsid(e.target.value)}
              />
            </label>
            <label className="block text-xs font-semibold uppercase tracking-wide text-ink-400">
              SoftAP password (min 8)
              <input
                type="password"
                className="mt-1 w-full rounded-xl border border-ink-200 px-3 py-2 text-sm font-normal normal-case text-ink-800"
                value={apPass}
                onChange={(e) => setApPass(e.target.value)}
              />
            </label>
          </div>
          {mosquittoHint && (
            <p className="rounded-xl bg-ink-50 px-3 py-2 font-mono text-[11px] text-ink-700">
              {mosquittoHint}
            </p>
          )}
          <div className="flex flex-wrap justify-between gap-2">
            <Button type="button" variant="secondary" onClick={() => setStep(2)} disabled={busy}>
              Back
            </Button>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="secondary" onClick={() => downloadNexusHomeLibraryZip()}>
                <Download className="h-4 w-4" /> Library
              </Button>
              <Button type="button" onClick={() => void handleDownload()} disabled={busy}>
                <Download className="h-4 w-4" /> {busy ? 'Downloading…' : 'Download Sketch'}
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
