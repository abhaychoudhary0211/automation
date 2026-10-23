import { createContext, useContext, useEffect, type ReactNode } from 'react'
import { ClerkProvider, useAuth, useUser } from '@clerk/clerk-react'
import { clerkPublishableKey, hasClerkConfig, isDemoMode } from '@/lib/config'
import { setApiTokenGetter } from '@/lib/apiClient'
import { getFirebaseApp } from '@/lib/firebase'

interface AuthState {
  isLoaded: boolean
  isSignedIn: boolean
  userId: string | null
  fullName: string
  email: string
  imageUrl: string
  isDemo: boolean
  getToken: () => Promise<string | null>
}

const demoAuth: AuthState = {
  isLoaded: true,
  isSignedIn: true,
  userId: 'demo-user',
  fullName: 'Demo Resident',
  email: 'demo@nexushome.app',
  imageUrl: '',
  isDemo: true,
  getToken: async () => null,
}

const AuthContext = createContext<AuthState>(demoAuth)

function ClerkAuthBridge({ children }: { children: ReactNode }) {
  const { user, isLoaded, isSignedIn } = useUser()
  const { getToken } = useAuth()

  useEffect(() => {
    setApiTokenGetter(() => getToken())
    // Initialize client Firebase app (web config) for project presence / future use
    getFirebaseApp()
    return () => setApiTokenGetter(null)
  }, [getToken])

  const value: AuthState = {
    isLoaded,
    isSignedIn: Boolean(isSignedIn),
    userId: user?.id ?? null,
    fullName: user?.fullName ?? user?.firstName ?? 'Resident',
    email: user?.primaryEmailAddress?.emailAddress ?? '',
    imageUrl: user?.imageUrl ?? '',
    isDemo: false,
    getToken: () => getToken(),
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function AuthProvider({ children }: { children: ReactNode }) {
  if (hasClerkConfig() && clerkPublishableKey) {
    return (
      <ClerkProvider
        publishableKey={clerkPublishableKey}
        afterSignOutUrl="/"
        signInFallbackRedirectUrl="/app"
        signUpFallbackRedirectUrl="/app"
        afterSignInUrl="/app"
        afterSignUpUrl="/app"
      >
        <ClerkAuthBridge>{children}</ClerkAuthBridge>
      </ClerkProvider>
    )
  }

  if (isDemoMode || !clerkPublishableKey) {
    return <AuthContext.Provider value={demoAuth}>{children}</AuthContext.Provider>
  }

  return (
    <div className="flex min-h-dvh items-center justify-center p-6 text-center">
      <div className="max-w-md space-y-3">
        <h1 className="font-display text-xl font-bold text-ink-900">Missing Clerk key</h1>
        <p className="text-sm text-ink-500">
          Set <code className="rounded bg-ink-100 px-1">VITE_CLERK_PUBLISHABLE_KEY</code> or enable{' '}
          <code className="rounded bg-ink-100 px-1">VITE_DEMO_MODE=true</code>.
        </p>
      </div>
    </div>
  )
}

export function useAuthUser() {
  return useContext(AuthContext)
}
