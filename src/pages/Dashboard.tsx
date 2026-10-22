import { useMemo, useState } from 'react'
import { Plus, Wifi, WifiOff, Zap } from 'lucide-react'
import { useHomeContext } from '@/context/HomeContext'
import { useAuthUser } from '@/hooks/useAuthUser'
import { DeviceCard } from '@/components/devices/DeviceCard'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { createHome } from '@/services/homes'
import { createRoom } from '@/services/rooms'
import { createDevice } from '@/services/devices'
import type { DeviceType } from '@/types'

export function Dashboard() {
  const { userId } = useAuthUser()
  const { activeHome, rooms, devices, loading, error, refreshDemo } = useHomeContext()
  const [homeOpen, setHomeOpen] = useState(false)
  const [deviceOpen, setDeviceOpen] = useState(false)
  const [homeName, setHomeName] = useState('')
  const [location, setLocation] = useState('')
  const [deviceName, setDeviceName] = useState('')
  const [deviceType, setDeviceType] = useState<DeviceType>('light')
  const [roomId, setRoomId] = useState('')
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)

  const online = devices.filter((d) => d.status === 'online').length
  const powered = devices.filter((d) => d.state.power).length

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
      const message = err instanceof Error ? err.message : 'Failed to create home'
      setFormError(
        /unauthorized|token|jwt|secret/i.test(message)
          ? `${message}. Re-paste a full CLERK_SECRET_KEY from the Clerk dashboard into .env, then restart npm run dev:all.`
          : message,
      )
    } finally {
      setBusy(false)
    }
  }

  async function handleCreateDevice(e: React.FormEvent) {
    e.preventDefault()
    if (!activeHome || !deviceName.trim() || !roomId) return
    setBusy(true)
    setFormError(null)
    try {
      await createDevice(activeHome.id, {
        roomId,
        name: deviceName.trim(),
        type: deviceType,
      })
      setDeviceOpen(false)
      setDeviceName('')
      refreshDemo()
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to add device')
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
          Create your first home to start monitoring devices worldwide.
        </p>
        <Button className="mt-6" onClick={() => setHomeOpen(true)}>
          <Plus className="h-4 w-4" /> Add home
        </Button>
        <Modal open={homeOpen} title="Create a home" onClose={() => setHomeOpen(false)}>
          <HomeForm
            name={homeName}
            location={location}
            busy={busy}
            error={formError}
            onName={setHomeName}
            onLocation={setLocation}
            onSubmit={handleCreateHome}
          />
        </Modal>
      </div>
    )
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="animate-fade-up">
          <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
            Dashboard
          </h1>
          <p className="mt-1 text-sm text-ink-500">
            Real-time status and remote control for {activeHome.name}.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 animate-fade-up" style={{ animationDelay: '80ms' }}>
          <Button variant="secondary" onClick={() => setHomeOpen(true)}>
            <Plus className="h-4 w-4" /> Home
          </Button>
          <Button
            onClick={() => {
              setRoomId(rooms[0]?.id ?? '')
              setDeviceOpen(true)
            }}
            disabled={rooms.length === 0}
          >
            <Plus className="h-4 w-4" /> Device
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-3">
        {[
          {
            label: 'Devices online',
            value: `${online}/${devices.length}`,
            icon: online ? Wifi : WifiOff,
          },
          { label: 'Currently on', value: String(powered), icon: Zap },
          { label: 'Rooms', value: String(rooms.length), icon: Wifi },
        ].map(({ label, value, icon: Icon }, i) => (
          <div
            key={label}
            className="rounded-2xl border border-ink-100 bg-white/80 p-4 animate-fade-up"
            style={{ animationDelay: `${i * 70}ms` }}
          >
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-ink-400">{label}</p>
              <Icon className="h-4 w-4 text-brand-600" />
            </div>
            <p className="mt-2 font-display text-2xl font-bold text-ink-900">{value}</p>
          </div>
        ))}
      </div>

      {byRoom.map(({ room, devices: roomDevices }, ri) => (
        <section key={room.id} className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-ink-900">{room.name}</h2>
            <span className="text-xs text-ink-400">{roomDevices.length} devices</span>
          </div>
          {roomDevices.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-ink-200 bg-white/50 px-4 py-8 text-center text-sm text-ink-400">
              No devices in this room yet.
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

      <Modal open={homeOpen} title="Create a home" onClose={() => setHomeOpen(false)}>
        <HomeForm
          name={homeName}
          location={location}
          busy={busy}
          error={formError}
          onName={setHomeName}
          onLocation={setLocation}
          onSubmit={handleCreateHome}
        />
      </Modal>

      <Modal open={deviceOpen} title="Add device" onClose={() => setDeviceOpen(false)}>
        <form className="space-y-4" onSubmit={handleCreateDevice}>
          {formError && (
            <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{formError}</p>
          )}
          <Field label="Name">
            <input
              required
              value={deviceName}
              onChange={(e) => setDeviceName(e.target.value)}
              className="field"
              placeholder="Kitchen light"
            />
          </Field>
          <Field label="Room">
            <select
              required
              value={roomId}
              onChange={(e) => setRoomId(e.target.value)}
              className="field"
            >
              {rooms.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Type">
            <select
              value={deviceType}
              onChange={(e) => setDeviceType(e.target.value as DeviceType)}
              className="field"
            >
              <option value="light">Light</option>
              <option value="fan">Fan</option>
              <option value="switch">Switch / appliance</option>
              <option value="thermostat">Thermostat</option>
              <option value="sensor">Sensor</option>
              <option value="other">Other</option>
            </select>
          </Field>
          <Button type="submit" disabled={busy} className="w-full">
            {busy ? 'Saving…' : 'Add device'}
          </Button>
        </form>
      </Modal>
    </div>
  )
}

function HomeForm({
  name,
  location,
  busy,
  error,
  onName,
  onLocation,
  onSubmit,
}: {
  name: string
  location: string
  busy: boolean
  error?: string | null
  onName: (v: string) => void
  onLocation: (v: string) => void
  onSubmit: (e: React.FormEvent) => void
}) {
  return (
    <form className="space-y-4" onSubmit={onSubmit}>
      {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p>}
      <Field label="Home name">
        <input
          required
          value={name}
          onChange={(e) => onName(e.target.value)}
          className="field"
          placeholder="Downtown loft"
        />
      </Field>
      <Field label="Location label">
        <input
          value={location}
          onChange={(e) => onLocation(e.target.value)}
          className="field"
          placeholder="Tokyo, JP"
        />
      </Field>
      <Button type="submit" disabled={busy} className="w-full">
        {busy ? 'Creating…' : 'Create home'}
      </Button>
    </form>
  )
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">{label}</span>
      <div className="[&_.field]:w-full [&_.field]:rounded-xl [&_.field]:border [&_.field]:border-ink-200 [&_.field]:bg-ink-50 [&_.field]:px-3 [&_.field]:py-2.5 [&_.field]:text-sm [&_.field]:outline-none [&_.field]:focus:border-brand-500">
        {children}
      </div>
    </label>
  )
}
