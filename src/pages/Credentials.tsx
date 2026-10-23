import { useEffect, useState } from 'react'
import { Eye, EyeOff, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { defaultLabBroker, type FirmwareBrokerConfig } from '@/lib/esp32Firmware'

const BROKER_KEY = 'nexus.firmwareBroker'

/**
 * Browser-local notes only. ESP auth is per-device (DEVICE_ID + Mosquitto password in Zero Code).
 * Vercel bridge uses MQTT_USERNAME=nexus_bridge from server env — not this form.
 */
function loadBroker(): FirmwareBrokerConfig {
  const defaults = defaultLabBroker()
  try {
    const raw = localStorage.getItem(BROKER_KEY)
    if (raw) {
      const saved = JSON.parse(raw) as Partial<FirmwareBrokerConfig>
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

function persistKeys(username: string, password: string) {
  const defaults = defaultLabBroker()
  const next: FirmwareBrokerConfig = {
    ...defaults,
    username,
    password,
  }
  localStorage.setItem(BROKER_KEY, JSON.stringify(next))
  return next
}

export function Credentials() {
  const [broker, setBroker] = useState(loadBroker)
  const [showPass, setShowPass] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    persistKeys(broker.username, broker.password)
  }, [broker.username, broker.password])

  function save() {
    setBroker(persistKeys(broker.username, broker.password))
    setSaved(true)
    window.setTimeout(() => setSaved(false), 2000)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Credentials</h1>
          <p className="mt-1 text-sm text-ink-500">
            Reference for the <strong>server bridge</strong> account. ESP boards do not use these —
            Zero Code burns per-device Mosquitto user = device id.
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={() => setBroker(loadBroker())}>
          <RefreshCw className="h-4 w-4" />
        </Button>
      </div>

      <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
        Production: set <code>MQTT_USERNAME=nexus_bridge</code> and matching{' '}
        <code>MQTT_PASSWORD</code> on Vercel / <code>.env</code> (preserve existing passwd unless
        wrong). ESP: <code>mosquitto_passwd -b</code> with username = Firestore device id /{' '}
        <code>devices/{'{id}'}</code>.
      </p>

      <div className="max-w-xl space-y-4 rounded-2xl border border-ink-100 bg-white p-5">
        <h2 className="font-display text-base font-semibold text-ink-900">
          Bridge account (server only)
        </h2>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">
            Bridge username
          </span>
          <input
            className="w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm"
            value={broker.username}
            onChange={(e) => setBroker((b) => ({ ...b, username: e.target.value }))}
            placeholder="nexus_bridge"
            autoComplete="off"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">
            Bridge password
          </span>
          <div className="flex gap-2">
            <input
              type={showPass ? 'text' : 'password'}
              className="w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm"
              value={broker.password}
              onChange={(e) => setBroker((b) => ({ ...b, password: e.target.value }))}
              autoComplete="off"
            />
            <Button
              type="button"
              variant="secondary"
              className="!px-3"
              onClick={() => setShowPass((v) => !v)}
              aria-label={showPass ? 'Hide secret' : 'Show secret'}
            >
              {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          </div>
        </label>
        <Button type="button" onClick={save}>
          {saved ? 'Saved' : 'Save locally'}
        </Button>
      </div>
    </div>
  )
}
