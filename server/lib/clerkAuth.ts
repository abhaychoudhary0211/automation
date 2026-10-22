import { verifyToken } from '@clerk/backend'

export type AuthUser = {
  userId: string
}

function getClerkSecret(): string {
  const key = process.env.CLERK_SECRET_KEY
  if (!key) throw new Error('CLERK_SECRET_KEY is not set')
  return key
}

/**
 * Verifies the Clerk session JWT from Authorization: Bearer <token>.
 * Never trusts a client-supplied user id without verification.
 */
export async function requireClerkUser(authHeader: string | undefined): Promise<AuthUser> {
  if (!authHeader?.startsWith('Bearer ')) {
    throw Object.assign(new Error('Missing or invalid Authorization header'), { status: 401 })
  }

  const token = authHeader.slice('Bearer '.length).trim()
  if (!token) {
    throw Object.assign(new Error('Missing bearer token'), { status: 401 })
  }

  try {
    const authorizedParties = [
      process.env.CLERK_AUTHORIZED_PARTY,
      process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : undefined,
      'https://automation-nexus.vercel.app',
      'http://localhost:5173',
    ].filter((v): v is string => Boolean(v))

    const payload = await verifyToken(token, {
      secretKey: getClerkSecret(),
      // Protects against cookie/token reuse across unexpected origins
      authorizedParties,
    })
    const userId = payload.sub
    if (!userId) {
      throw Object.assign(new Error('Token missing subject'), { status: 401 })
    }
    return { userId }
  } catch (err) {
    const raw = err instanceof Error ? err.message : 'Unauthorized'
    const message = /server error has occurred/i.test(raw)
      ? 'Clerk could not verify the session (check CLERK_SECRET_KEY and Clerk allowed domains for this Vercel URL)'
      : raw
    throw Object.assign(new Error(message), { status: 401 })
  }
}
