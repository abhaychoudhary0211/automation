import { isDemoMode, isSecureApiEnabled } from '@/lib/config'
import { apiFetch } from '@/lib/apiClient'
import type { ActivityLog } from '@/types'

export async function fetchActivity(homeId: string): Promise<ActivityLog[]> {
  if (isDemoMode) {
    return []
  }
  if (!isSecureApiEnabled()) {
    return []
  }
  const res = await apiFetch<{ activity: ActivityLog[] }>(
    `/api/activity?homeId=${encodeURIComponent(homeId)}`,
  )
  return res.activity ?? []
}
