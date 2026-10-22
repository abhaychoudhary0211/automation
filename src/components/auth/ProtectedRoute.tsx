import { SignedIn, SignedOut, RedirectToSignIn } from '@clerk/clerk-react'
import { hasClerkConfig, isDemoMode } from '@/lib/config'
import type { ReactNode } from 'react'

export function ProtectedRoute({ children }: { children: ReactNode }) {
  if (isDemoMode || !hasClerkConfig()) {
    return <>{children}</>
  }

  return (
    <>
      <SignedIn>{children}</SignedIn>
      <SignedOut>
        <RedirectToSignIn />
      </SignedOut>
    </>
  )
}
