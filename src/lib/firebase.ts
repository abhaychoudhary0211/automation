import { initializeApp, type FirebaseApp } from 'firebase/app'
import { getFirestore, type Firestore } from 'firebase/firestore'
import { hasFirebaseConfig } from './config'

/**
 * Client Firebase app (web config only).
 * Direct client Firestore access is denied by security rules.
 * All reads/writes go through /api with Clerk JWT + Admin SDK.
 */
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID,
}

let app: FirebaseApp | null = null
let db: Firestore | null = null

export function getFirebaseApp(): FirebaseApp | null {
  if (!hasFirebaseConfig()) return null
  if (!app) {
    app = initializeApp(firebaseConfig)
  }
  return app
}

/** Exposed for diagnostics only — do not use for app data access. */
export function getDb(): Firestore | null {
  const firebaseApp = getFirebaseApp()
  if (!firebaseApp) return null
  if (!db) {
    db = getFirestore(firebaseApp)
  }
  return db
}

export function getFirebaseProjectId(): string | undefined {
  return import.meta.env.VITE_FIREBASE_PROJECT_ID
}
