/** Server-only env helpers. Never import this from src/. Never import firebase-admin here. */

import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

export function hasServiceAccountConfig(): boolean {
  const path = process.env.FIREBASE_SERVICE_ACCOUNT_PATH?.trim()
  if (path && existsSync(resolve(process.cwd(), path))) return true
  return Boolean(process.env.FIREBASE_SERVICE_ACCOUNT_JSON?.trim())
}

export function getMissingServerEnv(): string[] {
  const missing: string[] = []
  if (!process.env.CLERK_SECRET_KEY?.trim()) missing.push('CLERK_SECRET_KEY')
  if (!hasServiceAccountConfig()) {
    missing.push('FIREBASE_SERVICE_ACCOUNT_PATH|FIREBASE_SERVICE_ACCOUNT_JSON')
  }
  return missing
}

export function assertServerReady(): { ok: true } | { ok: false; missing: string[] } {
  const missing = getMissingServerEnv()
  if (missing.length) return { ok: false, missing }
  return { ok: true }
}
