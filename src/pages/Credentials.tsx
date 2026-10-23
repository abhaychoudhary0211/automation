import { useEffect, useState } from 'react'
import { Eye, EyeOff, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/Button'
import { defaultLabBroker, type FirmwareBrokerConfig } from '@/lib/esp32Firmware'

const BROKER_KEY = 'nexus.firmwareBroker'

function loadBroker(): FirmwareBrokerConfig {
  try {
    const raw = localStorage.getItem(BROKER_KEY)
    if (raw) return { ...defaultLabBroker(), ...JSON.parse(raw) }
  } catch {
    /* ignore */
  }
  return defaultLabBroker()
}

/**
 * Broker credentials used when generating Zero Code firmware.
 * (Nexus equivalent of cloud “App Key / Secret” — MQTT user/pass + host.)
 */
export function Credentials() {
  const [broker, setBroker] = useState(loadBroker)
  const [showPass, setShowPass] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    localStorage.setItem(BROKER_KEY, JSON.stringify(broker))
  }, [broker])

  function save() {
    localStorage.setItem(BROKER_KEY, JSON.stringify(broker))
    setSaved(true)
    window.setTimeout(() => setSaved(false), 2000)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold text-ink-900">Credentials</h1>
          <p className="mt-1 text-sm text-ink-500">
            MQTT broker settings for ESP32 Zero Code downloads. Keep these private.
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={() => setBroker(loadBroker())}>
          <RefreshCw className="h-4 w-4" />
        </Button>
      </div>

      <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
        Production VPS: <code>mqtt.iamabhay0211.site</code> port <code>8883</code> + TLS. Same
        username/password as Mosquitto on the server. Stored in this browser only for Zero Code
        downloads — also set <code>MQTT_*</code> on Vercel for the live app bridge.
      </p>

      <div className="max-w-xl space-y-4 rounded-2xl border border-ink-100 bg-white p-5">
        <h2 className="font-display text-base font-semibold text-ink-900">MQTT broker</h2>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">Host</span>
          <input
            className="w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm"
            value={broker.host}
            onChange={(e) => setBroker((b) => ({ ...b, host: e.target.value.trim() }))}
            placeholder="mqtt.iamabhay0211.site"
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">Port</span>
          <input
            type="number"
            className="w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm"
            value={broker.port}
            onChange={(e) => setBroker((b) => ({ ...b, port: Number(e.target.value) || 1883 }))}
          />
        </label>
        <label className="flex items-center gap-2 text-sm text-ink-700">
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
          Use TLS (mqtts)
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">
            Username
          </span>
          <input
            className="w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm"
            value={broker.username}
            onChange={(e) => setBroker((b) => ({ ...b, username: e.target.value }))}
          />
        </label>
        <label className="block space-y-1.5">
          <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">
            Password
          </span>
          <div className="flex gap-2">
            <input
              type={showPass ? 'text' : 'password'}
              className="w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm"
              value={broker.password}
              onChange={(e) => setBroker((b) => ({ ...b, password: e.target.value }))}
            />
            <Button
              type="button"
              variant="secondary"
              className="!px-3"
              onClick={() => setShowPass((v) => !v)}
              aria-label={showPass ? 'Hide password' : 'Show password'}
            >
              {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </Button>
          </div>
        </label>
        <Button type="button" onClick={save}>
          {saved ? 'Saved' : 'Save credentials'}
        </Button>
      </div>
    </div>
  )
}
