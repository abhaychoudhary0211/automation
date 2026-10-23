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
 * Credentials for Zero Code — Sinric-style App Key / Secret in the .ino.
 * Host/port go only into NexusConfig.h (not the main sketch).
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
            App Key / Secret for Zero Code (like Sinric Pro). Broker host &amp; port are written
            only into <code className="rounded bg-ink-100 px-1">NexusConfig.h</code>, not the main
            sketch.
          </p>
        </div>
        <Button type="button" variant="secondary" onClick={() => setBroker(loadBroker())}>
          <RefreshCw className="h-4 w-4" />
        </Button>
      </div>

      <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
        Must match the Mosquitto user on your VPS. Also set the same values as{' '}
        <code>MQTT_USERNAME</code> / <code>MQTT_PASSWORD</code> on Vercel for the app bridge.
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

        <details className="rounded-xl border border-ink-100 bg-ink-50/50 p-3">
          <summary className="cursor-pointer text-sm font-semibold text-ink-700">
            Cloud endpoint (advanced)
          </summary>
          <p className="mt-2 text-[11px] text-ink-400">
            Written only to NexusConfig.h — not listed as MQTT host/port in the main sketch.
          </p>
          <div className="mt-3 space-y-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                Host
              </span>
              <input
                className="w-full rounded-xl border border-ink-200 bg-white px-3 py-2.5 text-sm"
                value={broker.host}
                onChange={(e) => setBroker((b) => ({ ...b, host: e.target.value.trim() }))}
                placeholder="mqtt.iamabhay0211.site"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-ink-400">
                Port
              </span>
              <input
                type="number"
                className="w-full rounded-xl border border-ink-200 bg-white px-3 py-2.5 text-sm"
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
              Use TLS
            </label>
          </div>
        </details>

        <Button type="button" onClick={save}>
          {saved ? 'Saved' : 'Save credentials'}
        </Button>
      </div>
    </div>
  )
}
