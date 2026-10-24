import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Code2, Plus, QrCode, RefreshCw } from 'lucide-react'
import { useHomeContext } from '@/context/HomeContext'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { ZeroCodeWizard } from '@/components/firmware/ZeroCodeWizard'
import { formatErrorMessage } from '@/lib/apiClient'
import { clearBoardWifiCredentials, createDevice } from '@/services/devices'
import { claimDevice } from '@/services/claim'
import type { Device, DeviceType } from '@/types'

export function Devices() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { activeHome, rooms, devices, loading, refreshDemo } = useHomeContext()
  const [addOpen, setAddOpen] = useState(false)
  const [zeroOpen, setZeroOpen] = useState(false)
  const [claimOpen, setClaimOpen] = useState(false)
  const [preselect, setPreselect] = useState<string[]>([])
  const [name, setName] = useState('')
  const [roomId, setRoomId] = useState('')
  const [type, setType] = useState<DeviceType>('switch')
  const [claimId, setClaimId] = useState('')
  const [claimSecret, setClaimSecret] = useState('')
  const [claimName, setClaimName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [resettingBoardId, setResettingBoardId] = useState<string | null>(null)
  const [wifiResetError, setWifiResetError] = useState<string | null>(null)
  const [wifiResetMessage, setWifiResetMessage] = useState<string | null>(null)

  const boardIds = Array.from(
    new Set(
      devices
        .map((device) => device.mqttTopic?.match(/^boards\/(nxb-[^/]+)\//)?.[1])
        .filter((boardId): boardId is string => Boolean(boardId)),
    ),
  )

  useEffect(() => {
    const c = searchParams.get('claim')
    const s = searchParams.get('secret')
    if (c || s) {
      setClaimId(c ?? '')
      setClaimSecret(s ?? '')
      setClaimOpen(true)
      setRoomId(rooms[0]?.id ?? '')
      setSearchParams({}, { replace: true })
    }
  }, [searchParams, setSearchParams, rooms])

  function openZeroCode(device?: Device) {
    setPreselect(device ? [device.id] : [])
    setZeroOpen(true)
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault()
    if (!activeHome || !name.trim() || !roomId) return
    setBusy(true)
    setError(null)
    try {
      await createDevice(activeHome.id, {
        roomId,
        name: name.trim(),
        type,
      })
      setAddOpen(false)
      setName('')
      refreshDemo()
    } catch (err) {
      setError(formatErrorMessage(err, 'Failed to add device'))
    } finally {
      setBusy(false)
    }
  }

  async function handleClearBoardWifi(boardId: string) {
    if (!activeHome) return

    const confirmed = window.confirm(
      `Clear saved home Wi-Fi credentials for board ${boardId}? The board will restart into Nexus-Setup.`,
    )
    if (!confirmed) return

    setResettingBoardId(boardId)
    setWifiResetError(null)
    setWifiResetMessage(null)

    try {
      const result = await clearBoardWifiCredentials(boardId, activeHome.id)
      setWifiResetMessage(result.message)
    } catch (err) {
      setWifiResetError(formatErrorMessage(err, 'Failed to queue Wi-Fi reset'))
    } finally {
      setResettingBoardId(null)
    }
  }
  async function handleClaim(e: React.FormEvent) {
    e.preventDefault()
    if (!activeHome || !claimId.trim() || !claimSecret.trim() || !roomId) return
    setBusy(true)
    setError(null)
    try {
      await claimDevice({
        deviceId: claimId.trim(),
        claimSecret: claimSecret.trim(),
        homeId: activeHome.id,
        roomId,
        name: claimName.trim() || undefined,
        type,
      })
      setClaimOpen(false)
      setClaimId('')
      setClaimSecret('')
      setClaimName('')
      refreshDemo()
    } catch (err) {
      setError(formatErrorMessage(err, 'Failed to claim device'))
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return <p className="text-sm text-ink-500">Loading devices…</p>
  }

  if (!activeHome) {
    return <p className="text-sm text-ink-500">Create a home from the Dashboard first.</p>
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-bold text-ink-900">Devices</h1>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" onClick={() => refreshDemo()} aria-label="Refresh">
            <RefreshCw className="h-4 w-4" />
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              setRoomId(rooms[0]?.id ?? '')
              setError(null)
              setClaimOpen(true)
            }}
            disabled={rooms.length === 0}
          >
            <QrCode className="h-4 w-4" /> Claim device
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => openZeroCode()}
            disabled={devices.length === 0}
          >
            <Code2 className="h-4 w-4" /> Zero Code
          </Button>
          <Button
            type="button"
            onClick={() => {
              setRoomId(rooms[0]?.id ?? '')
              setAddOpen(true)
            }}
            disabled={rooms.length === 0}
          >
            <Plus className="h-4 w-4" /> Add Device
          </Button>
        </div>
      </div>

      {rooms.length === 0 && (
        <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Add a room under <strong>Rooms</strong> before creating devices.
        </p>
      )}

      {boardIds.length > 0 && (
        <section className="space-y-3 rounded-2xl border border-amber-200 bg-white p-4">
          <div>
            <h2 className="font-display text-base font-semibold text-ink-900">
              Board Wi-Fi
            </h2>
            <p className="mt-1 text-sm text-ink-500">
              Clear only the selected board’s saved home Wi-Fi credentials. Its board ID,
              MQTT credentials, TLS settings, and relay configuration are retained.
              The board restarts into Nexus-Setup.
            </p>
          </div>

          {wifiResetError && (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">
              {wifiResetError}
            </p>
          )}

          {wifiResetMessage && (
            <p className="rounded-xl bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
              {wifiResetMessage}
            </p>
          )}

          <div className="space-y-2">
            {boardIds.map((boardId) => (
              <div
                key={boardId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ink-100 p-3"
              >
                <div>
                  <p className="text-sm font-semibold text-ink-900">ESP32-S3 board</p>
                  <code className="text-xs text-ink-500">{boardId}</code>
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  disabled={resettingBoardId !== null}
                  onClick={() => void handleClearBoardWifi(boardId)}
                >
                  {resettingBoardId === boardId ? 'Sending command…' : 'Clear Wi-Fi credentials'}
                </Button>
              </div>
            ))}
          </div>
        </section>
      )}
      <div className="overflow-x-auto rounded-2xl border border-ink-100 bg-white">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="border-b border-ink-100 bg-ink-50/80 text-xs uppercase tracking-wide text-ink-400">
            <tr>
              <th className="px-4 py-3 font-semibold">Device</th>
              <th className="px-4 py-3 font-semibold">Room</th>
              <th className="px-4 py-3 font-semibold">Type</th>
              <th className="px-4 py-3 font-semibold">MQTT topic</th>
              <th className="px-4 py-3 font-semibold">Actions</th>
            </tr>
          </thead>
          <tbody>
            {devices.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-ink-400">
                  No devices yet.
                </td>
              </tr>
            ) : (
              devices.map((d) => {
                const room = rooms.find((r) => r.id === d.roomId)
                const topic = d.mqttTopic ?? `devices/${d.id}`
                return (
                  <tr key={d.id} className="border-b border-ink-50 last:border-0">
                    <td className="px-4 py-3">
                      <p className="font-semibold text-ink-900">{d.name}</p>
                      <code className="text-[10px] text-ink-400">{d.id}</code>
                    </td>
                    <td className="px-4 py-3 text-ink-600">{room?.name ?? '—'}</td>
                    <td className="px-4 py-3 capitalize text-ink-600">{d.type}</td>
                    <td className="max-w-[200px] truncate px-4 py-3 font-mono text-xs text-brand-800">
                      {topic}
                    </td>
                    <td className="px-4 py-3">
                      <Button
                        type="button"
                        variant="secondary"
                        className="!px-2.5 !py-1.5 text-xs"
                        onClick={() => openZeroCode(d)}
                      >
                        <Code2 className="h-3.5 w-3.5" /> Zero Code
                      </Button>
                    </td>
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>

      <Modal open={addOpen} title="Add device" onClose={() => setAddOpen(false)}>
        <form className="space-y-4" onSubmit={handleCreate}>
          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">Name</span>
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm"
              placeholder="Switch / light name"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">Room</span>
            <select
              required
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              className="w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm"
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">Type</span>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as DeviceType)}
              className="w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm"
            >
              <option value="switch">Switch</option>
              <option value="light">Light</option>
              <option value="fan">Fan</option>
              <option value="thermostat">Thermostat</option>
              <option value="sensor">Sensor</option>
              <option value="other">Other</option>
            </select>
          </label>
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? 'Saving…' : 'Create device'}
          </Button>
        </form>
      </Modal>

      <Modal
        open={zeroOpen}
        title="Zero Code"
        onClose={() => setZeroOpen(false)}
      >
        <ZeroCodeWizard
          rooms={rooms}
          devices={devices}
          homeId={activeHome?.id ?? ''}
          initialDeviceIds={preselect}
          onDone={() => {
            setZeroOpen(false)
            refreshDemo()
          }}
        />
      </Modal>

      <Modal open={claimOpen} title="Claim product device" onClose={() => setClaimOpen(false)}>
        <form className="space-y-4" onSubmit={handleClaim}>
          <p className="text-xs text-ink-500">
            Enter the Device ID and claim secret from the product QR (or scan opens this form).
            MQTT passwords are never entered here.
          </p>
          {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">
              Device ID
            </span>
            <input
              required
              value={claimId}
              onChange={(e) => setClaimId(e.target.value)}
              className="w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm font-mono"
              placeholder="nx-…"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">
              Claim secret
            </span>
            <input
              required
              value={claimSecret}
              onChange={(e) => setClaimSecret(e.target.value)}
              className="w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm font-mono"
              autoComplete="off"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">
              Display name
            </span>
            <input
              value={claimName}
              onChange={(e) => setClaimName(e.target.value)}
              className="w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm"
              placeholder="Living room switch"
            />
          </label>
          <label className="block space-y-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">Room</span>
            <select
              required
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              className="w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm"
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </label>
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? 'Claiming…' : 'Claim device'}
          </Button>
        </form>
      </Modal>
    </div>
  )
}
