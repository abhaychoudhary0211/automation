# Authentication

## Clerk (UI)

- Publishable key → `VITE_CLERK_PUBLISHABLE_KEY`
- Enable Email + Google in the Clerk dashboard
- Secret key → **server only** `CLERK_SECRET_KEY` (used by `/api` to verify JWTs)

## Data authorization

See **[FIREBASE_CLERK.md](./FIREBASE_CLERK.md)** for the full Clerk JWT → Admin SDK → Firestore flow.

Clients do not use Firebase Auth for Firestore. Ownership is enforced in API handlers using the verified Clerk `sub` as `ownerId`.
