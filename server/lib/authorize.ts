import { getAdminDb } from './firebaseAdmin'

export class HttpError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

/** Ensures the Clerk user owns the home before any nested read/write. */
export async function requireHomeAccess(userId: string, homeId: string) {
  const snap = await getAdminDb().collection('homes').doc(homeId).get()
  if (!snap.exists) {
    throw new HttpError(404, 'Home not found')
  }
  const data = snap.data() ?? {}
  if (data.ownerId !== userId) {
    throw new HttpError(403, 'Forbidden: you do not own this home')
  }
  return { id: snap.id, ...data }
}

export async function requireDeviceAccess(userId: string, deviceId: string) {
  const snap = await getAdminDb().collection('devices').doc(deviceId).get()
  if (!snap.exists) {
    throw new HttpError(404, 'Device not found')
  }
  const data = snap.data() ?? {}
  const homeId = String(data.homeId ?? '')
  await requireHomeAccess(userId, homeId)
  return { id: snap.id, homeId, ...data }
}

export async function requireAutomationAccess(userId: string, automationId: string) {
  const snap = await getAdminDb().collection('automations').doc(automationId).get()
  if (!snap.exists) {
    throw new HttpError(404, 'Automation not found')
  }
  const data = snap.data() ?? {}
  const homeId = String(data.homeId ?? '')
  await requireHomeAccess(userId, homeId)
  return { id: snap.id, homeId, ...data }
}
