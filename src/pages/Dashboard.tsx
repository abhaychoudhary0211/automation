import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Plus, Wifi, WifiOff } from 'lucide-react'
import { useHomeContext } from '@/context/HomeContext'
import { useAuthUser } from '@/hooks/useAuthUser'
import { DeviceCard } from '@/components/devices/DeviceCard'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { formatErrorMessage } from '@/lib/apiClient'
import { createHome } from '@/services/homes'
import { createRoom } from '@/services/rooms'
import { createDevice } from '@/services/devices'
import { isDeviceOnline } from '@/lib/devicePresence'

export function Dashboard() {
  const { userId } = useAuthUser()
  const { activeHome, rooms, devices, loading, error, refreshDemo } = useHomeContext()
  const [homeOpen, setHomeOpen] = useState(false)
  const [homeName, setHomeName] = useState('')
  const [location, setLocation] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const online = devices.filter((d) => isDeviceOnline(d)).length
  const offline = devices.length - online

  const byRoom = useMemo(() => {
    return rooms.map((room) => ({
      room,
      devices: devices.filter((d) => d.roomId === room.id),
    }))
  }, [rooms, devices])

  async function handleCreateHome(e: React.FormEvent) {
    e.preventDefault()
    if (!userId || !homeName.trim()) return
    setBusy(true)
    setFormError(null)
    try {
      const home = await createHome(userId, {
        name: homeName.trim(),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
        locationLabel: location.trim() || undefined,
      })
      const living = await createRoom(home.id, 'Living Room', 0)
      await createDevice(home.id, {
        roomId: living.id,
        name: 'Main Lights',
        type: 'light',
      })
      setHomeOpen(false)
      setHomeName('')
      setLocation('')
      refreshDemo()
    } catch (err) {
      const message = formatErrorMessage(err, 'Failed to create home')
      setFormError(
        /unauthorized|token|jwt|secret/i.test(message)
          ? `${message}. Check CLERK_SECRET_KEY in Vercel env vars, then redeploy.`
          : message,
      )
    } finally {
      setBusy(false)
    }
  }

  if (loading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center text-sm text-ink-500">
        Loading your homes…
      </div>
    )
  }

  if (!activeHome) {
    return (
      <div className="mx-auto max-w-lg rounded-3xl border border-ink-100 bg-white/80 p-8 text-center shadow-sm animate-fade-up">
        <h1 className="font-display text-2xl font-bold text-ink-900">Welcome home</h1>
        <p className="mt-2 text-sm text-ink-500">
          Create your first home to start monitoring devices.
        </p>
        <Button className="mt-6" onClick={() => setHomeOpen(true)}>
          <Plus className="h-4 w-4" /> Add home
        </Button>
        <Modal open={homeOpen} title="Create a home" onClose={() => setHomeOpen(false)}>
          <form className="space-y-4" onSubmit={handleCreateHome}>
            {formError && (
              <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{formError}</p>
            )}
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                Home name
              </span>
              <input
                required
                value={homeName}
                onChange={(e) => setHomeName(e.target.value)}
                className="w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm"
                placeholder="My home"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                Location
              </span>
              <input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                className="w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm"
                placeholder="Jaipur"
              />
            </label>
            <Button type="submit" disabled={busy} className="w-full">
              {busy ? 'Creating…' : 'Create home'}
            </Button>
          </form>
        </Modal>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-ink-500">{activeHome.name}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/app/rooms">
            <Button variant="secondary" type="button">
              Rooms
            </Button>
          </Link>
          <Link to="/app/devices">
            <Button type="button">Devices</Button>
          </Link>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-2xl border border-ink-100 bg-white p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">Online</p>
            <Wifi className="h-4 w-4 text-brand-600" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold text-ink-900">{online}</p>
        </div>
        <div className="rounded-2xl border border-ink-100 bg-white p-4">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">Offline</p>
            <WifiOff className="h-4 w-4 text-red-500" />
          </div>
          <p className="mt-2 font-display text-3xl font-bold text-ink-900">{offline}</p>
        </div>
      </div>

      {byRoom.map(({ room, devices: roomDevices }, ri) => (
        <section key={room.id} className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-ink-900">{room.name}</h2>
            <span className="text-xs text-ink-400">{roomDevices.length} devices</span>
          </div>
          {roomDevices.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-ink-200 bg-white/50 px-4 py-8 text-center text-sm text-ink-400">
              No devices in this room — add them under Devices.
            </p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {roomDevices.map((device, di) => (
                <DeviceCard key={device.id} device={device} delay={ri * 40 + di * 50} />
              ))}
            </div>
          )}
        </section>
      ))}
    </div>
  )
}
