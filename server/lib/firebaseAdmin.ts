import { readFileSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'
import { cert, getApps, initializeApp, type App, type ServiceAccount } from 'firebase-admin/app'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'
import { hasServiceAccountConfig } from './env'

export { hasServiceAccountConfig }

let app: App | null = null
let db: Firestore | null = null

/**
 * Loads the Google service account object.
 *
 * Priority:
 * 1. FIREBASE_SERVICE_ACCOUNT_PATH — path to a JSON file (recommended locally)
 * 2. FIREBASE_SERVICE_ACCOUNT_JSON — full JSON string (recommended on Vercel)
 *
 * Never log the returned object (contains private_key).
 */
function loadServiceAccount(): ServiceAccount {
  const pathEnv = process.env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim()
  if (pathEnv) {
    const absolute = resolve(process.cwd(), pathEnv)
    if (!existsSync(absolute)) {
      throw new Error(
        `FIREBASE_SERVICE_ACCOUNT_PATH file not found (resolved from project root). Check the path.`,
      )
    }
    try {
      const parsed = JSON.parse(readFileSync(absolute, 'utf8')) as ServiceAccount
      assertServiceAccountShape(parsed)
      return parsed
    } catch (e) {
      if (e instanceof Error && e.message.startsWith('FIREBASE_SERVICE_ACCOUNT')) throw e
      throw new Error('FIREBASE_SERVICE_ACCOUNT_PATH must point to valid service-account JSON')
    }
  }

  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim()
  if (!raw) {
    throw new Error(
      'Set FIREBASE_SERVICE_ACCOUNT_PATH (local file) or FIREBASE_SERVICE_ACCOUNT_JSON (env string)',
    )
  }

  try {
    // Vercel UI sometimes stores JSON with literal \\n sequences or wrapping quotes
    let normalized = raw
    if (
      (normalized.startsWith("'") && normalized.endsWith("'")) ||
      (normalized.startsWith('"') && normalized.endsWith('"'))
    ) {
      normalized = normalized.slice(1, -1)
    }
    const parsed = JSON.parse(normalized) as ServiceAccount & {
      private_key?: string
      privateKey?: string
    }
    // Ensure PEM newlines are real newlines for cert()
    const key = parsed.private_key ?? parsed.privateKey
    if (typeof key === 'string' && key.includes('\\n')) {
      const fixed = key.replace(/\\n/g, '\n')
      if (parsed.private_key) parsed.private_key = fixed
      if (parsed.privateKey) parsed.privateKey = fixed
    }
    assertServiceAccountShape(parsed)
    return parsed
  } catch (e) {
    if (e instanceof Error && e.message.startsWith('Service account JSON')) throw e
    throw new Error(
      'FIREBASE_SERVICE_ACCOUNT_JSON must be valid minified JSON (one line). Re-paste the service account file contents in Vercel.',
    )
  }
}

function assertServiceAccountShape(sa: ServiceAccount) {
  if (!sa || typeof sa !== 'object') {
    throw new Error('Service account JSON must be an object')
  }
  if (!sa.projectId && !(sa as { project_id?: string }).project_id) {
    // firebase-admin cert() accepts snake_case from the downloaded file
  }
  const email = sa.clientEmail ?? (sa as { client_email?: string }).client_email
  const key = sa.privateKey ?? (sa as { private_key?: string }).private_key
  if (!email || !key) {
    throw new Error(
      'Service account JSON must include client_email and private_key (standard Firebase private key file)',
    )
  }
}

export function getAdminApp(): App {
  if (app) return app
  const existing = getApps()[0]
  if (existing) {
    app = existing
    return app
  }
  const sa = loadServiceAccount()
  const projectId =
    sa.projectId ||
    (sa as { project_id?: string }).project_id ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    undefined

  app = initializeApp({
    credential: cert(sa),
    projectId,
  })
  return app
}

export function getAdminDb(): Firestore {
  if (db) return db
  db = getFirestore(getAdminApp())
  return db
}
