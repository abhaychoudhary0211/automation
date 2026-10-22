import { useState, type ReactNode } from 'react'
import { NavLink } from 'react-router-dom'
import {
  Home,
  LayoutDashboard,
  Menu,
  Settings,
  Sparkles,
  X,
  Zap,
} from 'lucide-react'
import { SignedIn, SignedOut, SignInButton, UserButton } from '@clerk/clerk-react'
import { cn } from '@/lib/cn'
import { hasClerkConfig, isDemoMode } from '@/lib/config'
import { useAuthUser } from '@/hooks/useAuthUser'
import { useHomeContext } from '@/context/HomeContext'

const nav = [
  { to: '/app', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/app/automations', label: 'Automations', icon: Zap },
  { to: '/app/settings', label: 'Settings', icon: Settings },
]

export function AppShell({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const { fullName, isDemo } = useAuthUser()
  const { activeHome, homes, setActiveHomeId } = useHomeContext()
  const clerk = hasClerkConfig()

  return (
    <div className="min-h-dvh lg:grid lg:grid-cols-[260px_1fr]">
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 w-[260px] border-r border-ink-100 bg-white/90 p-4 backdrop-blur-xl transition-transform lg:static lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="mb-8 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-700 text-white">
              <Home className="h-4 w-4" />
            </div>
            <div>
              <p className="font-display text-sm font-bold tracking-tight text-ink-900">
                Nexus Home
              </p>
              <p className="text-[11px] text-ink-400">Worldwide control</p>
            </div>
          </div>
          <button
            type="button"
            className="rounded-lg p-1 text-ink-500 lg:hidden"
            onClick={() => setOpen(false)}
            aria-label="Close menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {homes.length > 0 && (
          <label className="mb-6 block">
            <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wide text-ink-400">
              Active home
            </span>
            <select
              value={activeHome?.id ?? ''}
              onChange={(e) => setActiveHomeId(e.target.value)}
              className="w-full rounded-xl border border-ink-200 bg-ink-50 px-3 py-2.5 text-sm font-medium text-ink-800 outline-none focus:border-brand-500"
            >
              {homes.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <nav className="space-y-1">
          {nav.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={() => setOpen(false)}
              className={({ isActive }) =>
                cn(
                  'flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-semibold transition',
                  isActive
                    ? 'bg-brand-50 text-brand-800'
                    : 'text-ink-600 hover:bg-ink-50 hover:text-ink-900',
                )
              }
            >
              <Icon className="h-4 w-4" />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="absolute bottom-4 left-4 right-4 rounded-2xl border border-brand-100 bg-brand-50/80 p-3">
          <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-brand-800">
            <Sparkles className="h-3.5 w-3.5" />
            ESP32 path
          </div>
          <p className="text-[11px] leading-relaxed text-brand-700/80">
            Commands queue in Firestore for a future MQTT bridge. Hardware is not linked until a
            broker is configured — see Settings → ESP32 topics.
          </p>
        </div>
      </aside>

      {open && (
        <button
          type="button"
          className="fixed inset-0 z-30 bg-ink-900/30 lg:hidden"
          aria-label="Close menu"
          onClick={() => setOpen(false)}
        />
      )}

      <div className="flex min-h-dvh flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-3 border-b border-ink-100/80 bg-white/70 px-4 py-3 backdrop-blur-xl sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              className="rounded-xl border border-ink-200 p-2 text-ink-600 lg:hidden"
              onClick={() => setOpen(true)}
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <p className="font-display text-sm font-semibold text-ink-900 sm:text-base">
                {activeHome?.name ?? 'Your home'}
              </p>
              <p className="text-xs text-ink-500">
                {activeHome?.locationLabel ?? 'Remote monitoring'}
                {isDemo || isDemoMode ? ' · Demo mode' : ''}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <span className="hidden text-sm text-ink-500 sm:inline">{fullName}</span>
            {clerk ? (
              <>
                <SignedIn>
                  <UserButton afterSignOutUrl="/" />
                </SignedIn>
                <SignedOut>
                  <SignInButton mode="modal">
                    <button
                      type="button"
                      className="rounded-xl bg-brand-700 px-3 py-2 text-sm font-semibold text-white"
                    >
                      Sign in
                    </button>
                  </SignInButton>
                </SignedOut>
              </>
            ) : (
              <div className="flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-800">
                D
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  )
}
