export const isDemoMode = import.meta.env.VITE_DEMO_MODE === 'true'

/** Must be VITE_CLERK_PUBLISHABLE_KEY — Vite does not expose NEXT_PUBLIC_* vars. */
export const clerkPublishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY as
  | string
  | undefined

export function hasClerkConfig(): boolean {
  return Boolean(
    clerkPublishableKey &&
      clerkPublishableKey.startsWith('pk_') &&
      !clerkPublishableKey.includes('paste_your_key') &&
      !isDemoMode,
  )
}

export function hasFirebaseConfig(): boolean {
  return Boolean(
    import.meta.env.VITE_FIREBASE_API_KEY &&
      import.meta.env.VITE_FIREBASE_PROJECT_ID &&
      !isDemoMode,
  )
}

/** Real data path: Clerk UI auth + serverless API (Admin SDK). Demo stays on localStorage. */
export function isSecureApiEnabled(): boolean {
  return hasClerkConfig() && hasFirebaseConfig() && !isDemoMode
}
