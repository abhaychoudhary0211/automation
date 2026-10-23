import { useEffect, useState, type ComponentType } from 'react'
import { useClerk, useUser } from '@clerk/clerk-react'
import { Mail, MapPin, Pencil, Radio, User } from 'lucide-react'
import {
  hasClerkConfig,
  hasFirebaseConfig,
  isDemoMode,
  isSecureApiEnabled,
} from '@/lib/config'
import { fetchHealth, type HealthResponse, ApiError } from '@/lib/apiClient'
import { getFirebaseProjectId } from '@/lib/firebase'
import { useHomeContext } from '@/context/HomeContext'
import { useAuthUser } from '@/hooks/useAuthUser'
import { fetchActivity } from '@/services/activity'
import { Button } from '@/components/ui/Button'
import type { ActivityLog } from '@/types'

export function Settings() {
  const { email, fullName, imageUrl, isDemo } = useAuthUser()
  const { activeHome, devices } = useHomeContext()
  const [health, setHealth] = useState<HealthResponse | null>(null)
  const [healthError, setHealthError] = useState<string | null>(null)
  const [activity, setActivity] = useState<ActivityLog[]>([])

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
          <h2 className="font-display text-base font-semibold text-ink-900">ESP32 / MQTT topics</h2>
        </div>
        <p className="mb-3 text-sm text-ink-500">
          Toggles update Firestore and queue MQTT commands. Configure a TLS broker, set{' '}
          <code className="rounded bg-ink-100 px-1">MQTT_*</code> on Vercel, flash the ESP32 sketch,
          then verify — see <code className="rounded bg-ink-100 px-1">docs/MQTT.md</code>.
        </p>
        {devices.length === 0 ? (
          <p className="text-sm text-ink-400">Add devices on the Dashboard first.</p>
        ) : (
          <ul className="space-y-2">
            {devices.map((d) => (
              <li
                key={d.id}
                className="rounded-xl border border-ink-100 bg-ink-50/80 px-3 py-2 text-sm"
              >
                <p className="font-semibold text-ink-800">
                  {d.name}{' '}
                  <span className="font-normal capitalize text-ink-400">({d.type})</span>
                </p>
                <code className="mt-1 block break-all text-xs text-brand-800">
                  {d.mqttTopic ?? `homes/${d.homeId}/devices/${d.id}`}
                </code>
                <p className="mt-1 text-[11px] text-ink-400">
                  ESP32 subscribe: …/set · publish state: …/state · LWT: …/status
                </p>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-ink-400">
          Steps: <code className="rounded bg-ink-100 px-1">docs/MQTT.md</code>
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
