import { getAdminDb } from './firebaseAdmin'

export type ActivityType =
  | 'home_created'
  | 'room_created'
  | 'device_created'
  | 'device_updated'
  | 'automation_updated'

export async function writeActivityLog(input: {
  homeId: string
  ownerId: string
  type: ActivityType
  message: string
  meta?: Record<string, unknown>
}) {
  const t = Date.now()
  await getAdminDb().collection('activityLogs').add({
    homeId: input.homeId,
    ownerId: input.ownerId,
    type: input.type,
    message: input.message,
    meta: input.meta ?? null,
    createdAt: t,
  })
}
