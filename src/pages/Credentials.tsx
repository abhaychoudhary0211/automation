import { useEffect, useState } from 'react'
import { Eye, EyeOff, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { defaultLabBroker, type FirmwareBrokerConfig } from '@/lib/esp32Firmware'

const BROKER_KEY = 'nexus.firmwareBroker'

/** Only App Key / Secret are user-editable; cloud host/port stay product defaults. */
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

/**
 * Credentials for Zero Code — users only set App Key / Secret.
 * Broker host/port/TLS are fixed product defaults (not shown in the account UI).
 */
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
            App Key and App Secret for Zero Code downloads. Keep them private.
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={() => setBroker(loadBroker())}>
          <RefreshCw className="h-4 w-4" />
        </Button>
      </div>

      <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
        Must match your Mosquitto user. Use the same values as <code>MQTT_USERNAME</code> /{' '}
        <code>MQTT_PASSWORD</code> on the server for the app bridge.
      </p>

      <div className="max-w-xl space-y-4 rounded-2xl border border-ink-100 bg-white p-5">
        <h2 className="font-display text-base font-semibold text-ink-900">App credentials</h2>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">
            App Key
          </span>
          <input
            className="w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm"
            value={broker.username}
            onChange={(e) => setBroker((b) => ({ ...b, username: e.target.value }))}
            placeholder="nexus"
            autoComplete="off"
          />
          <span className="text-[11px] text-ink-400">Becomes #define APP_KEY in the .ino</span>
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">
            App Secret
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
          <span className="text-[11px] text-ink-400">Becomes #define APP_SECRET in the .ino</span>
        </label>

        <Button type="button" onClick={save}>
          {saved ? 'Saved' : 'Save credentials'}
        </Button>
      </div>
    </div>
  )
}
