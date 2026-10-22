import { Clock, Hand, Power } from 'lucide-react'
import { useHomeContext } from '@/context/HomeContext'
import { cn } from '@/lib/cn'

export function Automations() {
  const { automations, devices, toggleAutomation, activeHome } = useHomeContext()

  return (
    <div className="space-y-6">
      <div className="animate-fade-up">
        <h1 className="font-display text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
          Automations
        </h1>
        <p className="mt-1 text-sm text-ink-500">
          Schedules and scenes for {activeHome?.name ?? 'your home'}. Rules sync via Firestore;
          execution can be handled by a cloud worker or ESP32 bridge.
        </p>
      </div>

      {automations.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-ink-200 bg-white/60 px-4 py-12 text-center text-sm text-ink-400">
          No automations yet. Seed data appears in demo mode, or create rules in Firestore.
        </div>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {automations.map((auto, i) => {
            const TriggerIcon =
              auto.trigger.type === 'time' ? Clock : auto.trigger.type === 'manual' ? Hand : Power
            return (
              <article
                key={auto.id}
                className={cn(
                  'rounded-2xl border bg-white/80 p-5 animate-fade-up',
                  auto.enabled ? 'border-brand-200' : 'border-ink-100 opacity-80',
                )}
                style={{ animationDelay: `${i * 60}ms` }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-semibold text-ink-900">{auto.name}</h2>
                    <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-ink-500">
                      <TriggerIcon className="h-3.5 w-3.5" />
                      {auto.trigger.type === 'time'
                        ? `Every day at ${auto.trigger.at}`
                        : auto.trigger.type === 'manual'
                          ? 'Manual scene'
                          : 'Device-triggered'}
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={auto.enabled}
                    onClick={() => void toggleAutomation(auto)}
                    className={cn(
                      'relative h-7 w-12 rounded-full transition',
                      auto.enabled ? 'bg-brand-600' : 'bg-ink-200',
                    )}
                  >
                    <span
                      className={cn(
                        'absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition',
                        auto.enabled ? 'left-[22px]' : 'left-0.5',
                      )}
                    />
                  </button>
                </div>
                <ul className="mt-4 space-y-1.5 border-t border-ink-100 pt-3">
                  {auto.actions.map((action, idx) => {
                    const device = devices.find((d) => d.id === action.deviceId)
                    return (
                      <li key={idx} className="text-sm text-ink-600">
                        <span className="font-medium text-ink-800">
                          {device?.name ?? action.deviceId}
                        </span>
                        {' → '}
                        {action.type === 'set_power' && (action.power ? 'On' : 'Off')}
                        {action.type === 'set_brightness' && `Brightness ${action.brightness}%`}
                        {action.type === 'set_speed' && `Speed ${action.speed}`}
                      </li>
                    )
                  })}
                </ul>
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
