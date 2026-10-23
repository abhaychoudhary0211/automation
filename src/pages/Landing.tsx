import { Link, Navigate } from 'react-router-dom'
import { SignInButton, SignUpButton, SignedIn, SignedOut, useAuth } from '@clerk/clerk-react'
import { ArrowRight, Download, Globe2, Lock, Radio, Smartphone } from 'lucide-react'
import { hasClerkConfig, isDemoMode } from '@/lib/config'
import { downloadNexusHomeLibraryZip } from '@/lib/esp32Firmware'
import { Button } from '@/components/ui/Button'

export function Landing() {
  if (hasClerkConfig()) return <LandingWhenClerk />
  return <LandingContent clerk={false} />
}

/** Only mounted when ClerkProvider is active. */
function LandingWhenClerk() {
  const { isLoaded, isSignedIn } = useAuth()
  if (!isLoaded) return null
  if (isSignedIn) return <Navigate to="/app" replace />
  return <LandingContent clerk />
}

function LandingContent({ clerk }: { clerk: boolean }) {
  return (
    <div className="relative overflow-hidden">
      <div className="pointer-events-none absolute -right-24 top-10 h-72 w-72 rounded-full bg-brand-300/30 blur-3xl" />
      <div className="pointer-events-none absolute -left-16 bottom-20 h-64 w-64 rounded-full bg-glow/20 blur-3xl" />

      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <div className="flex items-center gap-2">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-700 font-display text-sm font-bold text-white">
            N
          </div>
          <span className="font-display text-lg font-bold tracking-tight text-ink-900">
            Nexus Home
          </span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            className="hidden sm:inline-flex"
            onClick={() => downloadNexusHomeLibraryZip()}
          >
            <Download className="h-4 w-4" /> ESP library
          </Button>
          {clerk ? (
            <>
              <SignedOut>
                <SignInButton mode="modal" forceRedirectUrl="/app">
                  <Button variant="ghost">Sign in</Button>
                </SignInButton>
                <SignUpButton mode="modal" forceRedirectUrl="/app">
                  <Button>Get started</Button>
                </SignUpButton>
              </SignedOut>
              <SignedIn>
                <Link to="/app">
                  <Button>
                    Open dashboard <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
              </SignedIn>
            </>
          ) : (
            <Link to="/app">
              <Button>
                {isDemoMode ? 'Launch demo' : 'Open app'} <ArrowRight className="h-4 w-4" />
              </Button>
            </Link>
          )}
        </div>
      </header>

      <section className="mx-auto grid max-w-6xl gap-10 px-4 pb-16 pt-8 sm:px-6 lg:grid-cols-[1.1fr_0.9fr] lg:items-center lg:pb-24 lg:pt-12">
        <div className="animate-fade-up">
          <p className="mb-4 font-display text-4xl font-bold tracking-tight text-brand-800 sm:text-5xl lg:text-6xl">
            Nexus Home
          </p>
          <h1 className="max-w-xl text-xl font-medium leading-snug text-ink-700 sm:text-2xl">
            Monitor and control lights, fans, and appliances from anywhere — built for ESP32 and
            secure MQTT.
          </h1>
          <p className="mt-4 max-w-lg text-sm leading-relaxed text-ink-500 sm:text-base">
            Sign in with Clerk (email or Google), sync homes through Firebase Firestore, and keep
            broker credentials off the client for a production-ready path to hardware.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            {clerk ? (
              <SignedOut>
                <SignUpButton mode="modal" forceRedirectUrl="/app">
                  <Button className="px-5 py-3">
                    Create free account <ArrowRight className="h-4 w-4" />
                  </Button>
                </SignUpButton>
                <SignInButton mode="modal" forceRedirectUrl="/app">
                  <Button variant="secondary" className="px-5 py-3">
                    Sign in with Google
                  </Button>
                </SignInButton>
              </SignedOut>
            ) : (
              <Link to="/app">
                <Button className="px-5 py-3">
                  Explore dashboard <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            )}
            {clerk && (
              <SignedIn>
                <Link to="/app">
                  <Button className="px-5 py-3">
                    Go to dashboard <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
              </SignedIn>
            )}
            <Button
              type="button"
              variant="secondary"
              className="px-5 py-3"
              onClick={() => downloadNexusHomeLibraryZip()}
            >
              <Download className="h-4 w-4" /> Download ESP library
            </Button>
          </div>
        </div>

        <div
          className="relative min-h-[320px] overflow-hidden rounded-3xl border border-ink-100 bg-ink-900 shadow-2xl animate-fade-up sm:min-h-[380px]"
          style={{ animationDelay: '120ms' }}
        >
          <div
            className="absolute inset-0 opacity-90"
            style={{
              background:
                'linear-gradient(145deg, #134e4a 0%, #0f172a 45%, #1e293b 100%), radial-gradient(circle at 70% 30%, rgba(251,191,36,0.35), transparent 40%)',
            }}
          />
          <div className="relative flex h-full flex-col justify-between p-6 text-white sm:p-8">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-brand-200">
                Live preview
              </p>
              <p className="mt-3 font-display text-2xl font-semibold">Living Room · 3 devices on</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              {['Ceiling Lights', 'Fan', 'Floor Lamp', 'AC'].map((name, i) => (
                <div
                  key={name}
                  className="rounded-2xl border border-white/10 bg-white/10 p-3 backdrop-blur"
                  style={{ animationDelay: `${i * 80}ms` }}
                >
                  <p className="text-xs text-white/60">{name}</p>
                  <p className="mt-1 font-display text-lg font-semibold">
                    {i % 2 === 0 ? 'On' : 'Standby'}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="border-t border-ink-100/80 bg-white/50">
        <div className="mx-auto grid max-w-6xl gap-6 px-4 py-14 sm:grid-cols-2 sm:px-6 lg:grid-cols-4">
          {[
            {
              icon: Globe2,
              title: 'Worldwide access',
              body: 'Responsive dashboard that works on phone, tablet, and desktop.',
            },
            {
              icon: Lock,
              title: 'Secure by design',
              body: 'Clerk auth + Firestore rules. MQTT secrets never ship to the browser.',
            },
            {
              icon: Radio,
              title: 'ESP32 / MQTT path',
              body: 'Commands queue for a server bridge to your TLS MQTT broker.',
            },
            {
              icon: Smartphone,
              title: 'Remote control',
              body: 'Toggle lights, fans, switches, and thermostats in real time.',
            },
          ].map(({ icon: Icon, title, body }, i) => (
            <div
              key={title}
              className="rounded-2xl border border-ink-100 bg-white/80 p-5 animate-fade-up"
              style={{ animationDelay: `${i * 60}ms` }}
            >
              <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                <Icon className="h-5 w-5" />
              </div>
              <h2 className="font-display text-base font-semibold text-ink-900">{title}</h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-500">{body}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
