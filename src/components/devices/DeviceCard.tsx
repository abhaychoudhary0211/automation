import {
  Activity,
  Fan,
  Lightbulb,
  Power,
  Thermometer,
  ToggleLeft,
  Wifi,
  WifiOff,
} from 'lucide-react'
import type { Device } from '@/types'
import { cn } from '@/lib/cn'
import { isDeviceOnline } from '@/lib/devicePresence'
import { useHomeContext } from '@/context/HomeContext'

const icons = {
  light: Lightbulb,
  fan: Fan,
  switch: ToggleLeft,
  thermostat: Thermometer,
  sensor: Activity,
  other: Power,
}

interface Props {
  device: Device
  delay?: number
}

export function DeviceCard({ device, delay = 0 }: Props) {
  const { toggleDevicePower, patchDevice } = useHomeContext()
  const isFan =
    device.type === 'fan' || /\bfan\b/i.test(device.name)

  const Icon = isFan ? Fan : (icons[device.type] ?? Power)
  const on = device.state.power
  const online = isDeviceOnline(device)

  return (
    <article
      className={cn(
        'group relative overflow-hidden rounded-2xl border p-4 transition duration-300 animate-fade-up',
        on
          ? 'border-glow/40 bg-gradient-to-br from-glow-soft via-white to-white shadow-md'
          : 'border-ink-100 bg-white/80 hover:border-brand-200',
      )}
      style={{ animationDelay: `${delay}ms` }}
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div
          className={cn(
            'flex h-11 w-11 items-center justify-center rounded-xl transition',
            on ? 'bg-glow text-ink-900 animate-pulse-glow' : 'bg-ink-100 text-ink-500',
          )}
        >
          <Icon
            className={cn(
              'h-5 w-5',
              isFan && on && 'animate-spin',
            )}
            style={isFan && on ? { animationDuration: '2s' } : undefined}
          />
        </div>
        <div className="flex items-center gap-1.5 text-xs font-medium">
          {online ? (
            <span className="inline-flex items-center gap-1 text-brand-700">
              <Wifi className="h-3.5 w-3.5" /> Online
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 text-ink-400">
              <WifiOff className="h-3.5 w-3.5" /> Offline
            </span>
          )}
        </div>
      </div>

      <h3 className="font-display text-base font-semibold text-ink-900">{device.name}</h3>
      <p className="mt-0.5 text-xs capitalize text-ink-500">{isFan ? 'Fan' : device.type}</p>

      <div className="mt-4 flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => void toggleDevicePower(device)}
          disabled={!online}
          title={online ? undefined : 'Device offline — wait for ESP MQTT status'}
          className={cn(
            'rounded-full px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40',
            on
              ? 'bg-ink-900 text-white hover:bg-ink-800'
              : 'bg-brand-700 text-white hover:bg-brand-800',
          )}
        >
          {on ? 'Turn off' : 'Turn on'}
        </button>

        {device.type === 'light' && !isFan && (
          <label className="flex flex-1 flex-col gap-1 text-[11px] font-medium text-ink-500">
            Brightness
            <input
              type="range"
              min={1}
              max={100}
              value={device.state.brightness ?? 50}
              disabled={!online || !on}
              onChange={(e) =>
                void patchDevice(device, { brightness: Number(e.target.value) })
              }
              className="accent-brand-600 disabled:opacity-40"
            />
          </label>
        )}

        {isFan && (
          <label className="flex flex-1 flex-col gap-1 text-[11px] font-medium text-ink-500">
            Speed
            <input
              type="range"
              min={1}
              max={5}
              value={device.state.speed ?? 1}
              disabled={!online || !on}
              onChange={(e) => void patchDevice(device, { speed: Number(e.target.value) })}
              className="accent-brand-600 disabled:opacity-40"
            />
          </label>
        )}

        {device.type === 'thermostat' && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              className="h-8 w-8 rounded-lg border border-ink-200 text-ink-700 hover:bg-ink-50"
              onClick={() =>
                void patchDevice(device, {
                  temperature: Math.max(16, (device.state.temperature ?? 22) - 1),
                })
              }
            >
              −
            </button>
            <span className="min-w-10 text-center font-display text-sm font-semibold">
              {device.state.temperature ?? 22}°
            </span>
            <button
              type="button"
              className="h-8 w-8 rounded-lg border border-ink-200 text-ink-700 hover:bg-ink-50"
              onClick={() =>
                void patchDevice(device, {
                  temperature: Math.min(30, (device.state.temperature ?? 22) + 1),
                })
              }
            >
              +
            </button>
          </div>
        )}
      </div>
    </article>
  )
}
