import { useEffect, useMemo, useState, type ComponentType } from 'react'
import { useClerk, useUser } from '@clerk/clerk-react'
import { Download, Mail, MapPin, Pencil, Radio, User } from 'lucide-react'
import {
  hasClerkConfig,
  hasFirebaseConfig,
  isDemoMode,
  isSecureApiEnabled,
} from '@/lib/config'
import { fetchHealth, type HealthResponse, ApiError } from '@/lib/apiClient'
import { getFirebaseProjectId } from '@/lib/firebase'
import {
  defaultLabBroker,
  downloadIno,
  generateDeviceIno,
  inoFilename,
  type FirmwareBrokerConfig,
} from '@/lib/esp32Firmware'
import { useHomeContext } from '@/context/HomeContext'
import { useAuthUser } from '@/hooks/useAuthUser'
import { fetchActivity } from '@/services/activity'
import { Button } from '@/components/ui/Button'
import type { ActivityLog, Device } from '@/types'

const BROKER_STORAGE_KEY = 'nexus.firmwareBroker'

export function Settings() {
  const { email, fullName, imageUrl, isDemo } = useAuthUser()
  const { activeHome, devices, rooms } = useHomeContext()
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [healthError, setHealthError] = useState<string | null>(null)
  const [activity, setActivity] = useState<ActivityLog[]>([])
  const [broker, setBroker] = useState<FirmwareBrokerConfig>(() => {
    try {
      const raw = localStorage.getItem(BROKER_STORAGE_KEY)
      if (raw) return { ...defaultLabBroker(), ...JSON.parse(raw) }
    } catch {
      /* ignore */
    }
    return defaultLabBroker()
  })

  useEffect(() => {
    localStorage.setItem(BROKER_STORAGE_KEY, JSON.stringify(broker))
  }, [broker])

  const devicesByRoom = useMemo(() => {
    const groups = rooms.map((room) => ({
      room,
      devices: devices.filter((d) => d.roomId === room.id),
    }))
    const orphan = devices.filter((d) => !rooms.some((r) => r.id === d.roomId))
    if (orphan.length) groups.push({ room: null, devices: orphan })
    return groups
  }, [rooms, devices])

  function downloadDevice(device: Device, roomName?: string) {
    const code = generateDeviceIno(device, broker, roomName)
    const room = rooms.find((r) => r.id === device.roomId) ?? null
    downloadIno(inoFilename(device, room), code)
  }

  function downloadRoom(roomName: string, list: Device[]) {
    for (const d of list) downloadDevice(d, roomName)
  }

  useEffect(() => {
    if (isDemoMode || isDemo || !hasClerkConfig()) {
      setHealth(null)
      setHealthError(null)
      return
    }
    let cancelled = false
    void fetchHealth()
      .then((h) => {
        if (!cancelled) {
          setHealth(h)
          setHealthError(null)
        }
      })
      .catch((e) => {
        if (!cancelled) {
          setHealth(null)
          if (e instanceof ApiError && e.missing?.length) {
            setHealthError(`API missing: ${e.missing.join(', ')}`)
          } else if (e instanceof TypeError) {
            setHealthError(
              'Cannot reach /api. Run `npm run dev:all` (Vite + local API) or deploy to Vercel.',
            )
          } else {
            setHealthError(e instanceof Error ? e.message : 'Health check failed')
          }
        }
      })
    return () => {
      cancelled = true
    }
  }, [isDemo])

  useEffect(() => {
    if (!activeHome || isDemoMode || isDemo || !isSecureApiEnabled()) {
      setActivity([])
      return
    }
    let cancelled = false
    void fetchActivity(activeHome.id)
      .then((rows) => {
        if (!cancelled) setActivity(rows)
      })
      .catch(() => {
        if (!cancelled) setActivity([])
      })
    return () => {
      cancelled = true
    }
  }, [activeHome, isDemo])

  const integrationRows = [
    {
      label: 'Account provider',
      value: hasClerkConfig() ? 'Clerk' : 'Not configured',
    },
    {
      label: 'Cloud database',
      value: hasFirebaseConfig()
        ? `Firebase (${getFirebaseProjectId() ?? 'project'})`
        : 'Not configured',
    },
    {
      label: 'API server',
      value: health
        ? health.ok
          ? 'Connected'
          : `Missing: ${(health.missing ?? []).join(', ') || 'unknown'}`
        : (healthError ?? 'Unchecked'),
    },
    { label: 'Active home', value: activeHome?.name ?? '—' },
    {
      label: 'Home location',
      value: activeHome?.locationLabel ?? '—',
    },
    { label: 'Devices', value: String(devices.length) },
  ]

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="animate-fade-up">
        <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          Settings
        </h1>
        <p className="mt-1 text-sm text-ink-500">
          Manage your personal details and see how this home connects to the cloud.
        </p>
      </div>

      {hasClerkConfig() && !isDemo ? (
        <ClerkPersonalDetails
          fullName={fullName}
          email={email}
          imageUrl={imageUrl}
          homeLabel={
            activeHome
              ? `${activeHome.name}${activeHome.locationLabel ? ` · ${activeHome.locationLabel}` : ''}`
              : '—'
          }
        />
      ) : (
        <PersonalDetailsCard
          fullName={fullName}
          email={email}
          imageUrl={imageUrl}
          username={null}
          phone={null}
          homeLabel={
            activeHome
              ? `${activeHome.name}${activeHome.locationLabel ? ` · ${activeHome.locationLabel}` : ''}`
              : '—'
          }
        />
      )}

      <section
        className="rounded-2xl border border-ink-100 bg-white/80 p-5 animate-fade-up"
        style={{ animationDelay: '80ms' }}
      >
        <h2 className="mb-3 font-display text-base font-semibold text-ink-900">Home & cloud</h2>
        <dl className="space-y-3">
          {integrationRows.map((row) => (
            <div
              key={row.label}
              className="flex items-start justify-between gap-4 border-b border-ink-50 pb-2 last:border-0"
            >
              <dt className="text-sm text-ink-500">{row.label}</dt>
              <dd className="max-w-[60%] text-right text-sm font-semibold text-ink-800">
                {row.value}
              </dd>
            </div>
          ))}
        </dl>
        {healthError && (
          <p className="mt-3 rounded-xl bg-amber-50 px-3 py-2 text-xs text-amber-900">{healthError}</p>
        )}
      </section>

      <section
        className="rounded-2xl border border-ink-100 bg-white/80 p-5 animate-fade-up"
        style={{ animationDelay: '110ms' }}
      >
        <div className="mb-3 flex items-center gap-2">
          <Radio className="h-4 w-4 text-brand-700" />
          <h2 className="font-display text-base font-semibold text-ink-900">
            ESP32 zero-code (.ino)
          </h2>
        </div>
        <p className="mb-3 text-sm text-ink-500">
          Download a ready sketch per device. Topic + broker are filled in — you only edit{' '}
          <code className="rounded bg-ink-100 px-1">WIFI_SSID</code> /{' '}
          <code className="rounded bg-ink-100 px-1">WIFI_PASS</code> before flashing.
        </p>
        <p className="mb-4 rounded-xl bg-brand-50/80 px-3 py-2 text-xs leading-relaxed text-brand-800">
          <strong>Why a PC LAN IP?</strong> For lab, the MQTT broker runs on your PC (
          <code className="rounded bg-white/80 px-1">npm run dev:lab</code>
          ). The ESP32 is a separate device — <code className="rounded bg-white/80 px-1">127.0.0.1</code>{' '}
          on the ESP means itself, not your PC. Use your PC’s Wi‑Fi/Ethernet IP (e.g.{' '}
          <code className="rounded bg-white/80 px-1">192.168.1.8</code>
          ). Later on VPS, put <code className="rounded bg-white/80 px-1">mqtt.yourdomain.com</code>{' '}
          and port <code className="rounded bg-white/80 px-1">8883</code> + TLS instead.
        </p>

        <div className="mb-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="block text-xs font-semibold uppercase tracking-wide text-ink-400">
            Broker host
            <input
              className="mt-1 w-full rounded-xl border border-ink-200 bg-white px-3 py-2 text-sm font-normal normal-case text-ink-800"
              value={broker.host}
              onChange={(e) => setBroker((b) => ({ ...b, host: e.target.value.trim() }))}
              placeholder="192.168.1.8 or mqtt.domain.com"
            />
          </label>
          <label className="block text-xs font-semibold uppercase tracking-wide text-ink-400">
            Port
            <input
              type="number"
              className="mt-1 w-full rounded-xl border border-ink-200 bg-white px-3 py-2 text-sm font-normal normal-case text-ink-800"
              value={broker.port}
              onChange={(e) =>
                setBroker((b) => ({ ...b, port: Number(e.target.value) || 1883 }))
              }
            />
          </label>
          <label className="flex items-end gap-2 pb-2 text-sm text-ink-700">
            <input
              type="checkbox"
              checked={broker.useTls}
              onChange={(e) =>
                setBroker((b) => ({
                  ...b,
                  useTls: e.target.checked,
                  port: e.target.checked ? 8883 : 1883,
                }))
              }
            />
            Use TLS (VPS)
          </label>
          <label className="block text-xs font-semibold uppercase tracking-wide text-ink-400">
            MQTT user
            <input
              className="mt-1 w-full rounded-xl border border-ink-200 bg-white px-3 py-2 text-sm font-normal normal-case text-ink-800"
              value={broker.username}
              onChange={(e) => setBroker((b) => ({ ...b, username: e.target.value }))}
            />
          </label>
          <label className="block text-xs font-semibold uppercase tracking-wide text-ink-400">
            MQTT password
            <input
              type="password"
              className="mt-1 w-full rounded-xl border border-ink-200 bg-white px-3 py-2 text-sm font-normal normal-case text-ink-800"
              value={broker.password}
              onChange={(e) => setBroker((b) => ({ ...b, password: e.target.value }))}
            />
          </label>
        </div>

        {devices.length === 0 ? (
          <p className="text-sm text-ink-400">Add devices on the Dashboard first.</p>
        ) : (
          <div className="space-y-4">
            {devicesByRoom.map(({ room, devices: list }) => {
              if (!list.length) return null
              const roomName = room?.name ?? 'Unassigned'
              return (
                <div key={room?.id ?? 'orphan'} className="rounded-xl border border-ink-100 p-3">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-display text-sm font-semibold text-ink-900">{roomName}</h3>
                    {room && list.length > 1 && (
                      <Button
                        type="button"
                        variant="secondary"
                        className="!px-2.5 !py-1.5 text-xs"
                        onClick={() => downloadRoom(roomName, list)}
                      >
                        <Download className="h-3.5 w-3.5" /> Download all in room
                      </Button>
                    )}
                  </div>
                  <ul className="space-y-2">
                    {list.map((d) => (
                      <li
                        key={d.id}
                        className="flex flex-wrap items-start justify-between gap-2 rounded-lg bg-ink-50/80 px-3 py-2 text-sm"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="font-semibold text-ink-800">
                            {d.name}{' '}
                            <span className="font-normal capitalize text-ink-400">({d.type})</span>
                          </p>
                          <code className="mt-1 block break-all text-xs text-brand-800">
                            {d.mqttTopic ?? `homes/${d.homeId}/devices/${d.id}`}
                          </code>
                        </div>
                        <Button
                          type="button"
                          className="!px-2.5 !py-1.5 text-xs shrink-0"
                          onClick={() => downloadDevice(d, roomName)}
                        >
                          <Download className="h-3.5 w-3.5" /> Download .ino
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              )
            })}
          </div>
        )}
        <p className="mt-3 text-xs text-ink-400">
          Template also lives at{' '}
          <code className="rounded bg-ink-100 px-1">firmware/esp32_nexus_device/</code>
        </p>
      </section>

      <section
        className="rounded-2xl border border-ink-100 bg-white/80 p-5 animate-fade-up"
        style={{ animationDelay: '140ms' }}
      >
        <h2 className="mb-3 font-display text-base font-semibold text-ink-900">Activity</h2>
        {activity.length === 0 ? (
          <p className="text-sm text-ink-500">No activity yet for this home.</p>
        ) : (
          <ul className="space-y-2">
            {activity.slice(0, 20).map((row) => (
              <li
                key={row.id}
                className="flex items-start justify-between gap-3 border-b border-ink-50 pb-2 text-sm last:border-0"
              >
                <span className="text-ink-700">{row.message}</span>
                <time className="shrink-0 text-xs text-ink-400">
                  {new Date(row.createdAt).toLocaleString()}
                </time>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  )
}

function ClerkPersonalDetails({
  fullName,
  email,
  imageUrl,
  homeLabel,
}: {
  fullName: string
  email: string
  imageUrl: string
  homeLabel: string
}) {
  const { user } = useUser()
  const { openUserProfile } = useClerk()
  const phone =
    user?.primaryPhoneNumber?.phoneNumber ?? user?.phoneNumbers?.[0]?.phoneNumber ?? null

  return (
    <PersonalDetailsCard
      fullName={fullName}
      email={email}
      imageUrl={imageUrl}
      username={user?.username ?? null}
      phone={phone}
      homeLabel={homeLabel}
      onEdit={() => openUserProfile()}
    />
  )
}

function PersonalDetailsCard({
  fullName,
  email,
  imageUrl,
  username,
  phone,
  homeLabel,
  onEdit,
}: {
  fullName: string
  email: string
  imageUrl: string
  username: string | null
  phone: string | null
  homeLabel: string
  onEdit?: () => void
}) {
  return (
    <section className="rounded-2xl border border-ink-100 bg-white/80 p-5 animate-fade-up">
      <div className="mb-4 flex items-start justify-between gap-3">
        <h2 className="font-display text-base font-semibold text-ink-900">Personal details</h2>
        {onEdit && (
          <Button type="button" variant="secondary" className="!py-2 !text-xs" onClick={onEdit}>
            <Pencil className="h-3.5 w-3.5" />
            Edit
          </Button>
        )}
      </div>

      <div className="flex items-center gap-4">
        {imageUrl ? (
          <img
            src={imageUrl}
            alt=""
            className="h-16 w-16 rounded-2xl object-cover ring-2 ring-brand-100"
          />
        ) : (
          <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-brand-50 text-brand-800">
            <User className="h-7 w-7" />
          </div>
        )}
        <div className="min-w-0">
          <p className="font-display text-lg font-semibold text-ink-900">{fullName}</p>
          <p className="truncate text-sm text-ink-500">{email || 'No email on file'}</p>
        </div>
      </div>

      <dl className="mt-5 space-y-3 border-t border-ink-50 pt-4">
        <DetailRow icon={User} label="Full name" value={fullName || '—'} />
        <DetailRow icon={Mail} label="Email" value={email || '—'} />
        <DetailRow icon={User} label="Username" value={username || 'Not set'} />
        <DetailRow icon={Mail} label="Phone" value={phone || 'Not set'} />
        <DetailRow icon={MapPin} label="Home" value={homeLabel} />
      </dl>

      {onEdit && (
        <p className="mt-4 text-xs text-ink-400">
          Edit opens your Clerk profile (name, email, phone, password, Google, photo).
        </p>
      )}
    </section>
  )
}

function DetailRow({
  icon: Icon,
  label,
  value,
}: {
  icon: ComponentType<{ className?: string }>
  label: string
  value: string
}) {
  return (
    <div className="flex items-start gap-3">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-ink-400" />
      <div className="min-w-0 flex-1">
        <dt className="text-xs font-semibold uppercase tracking-wide text-ink-400">{label}</dt>
        <dd className="truncate text-sm font-medium text-ink-800">{value}</dd>
      </div>
    </div>
  )
}
