import { isDemoMode, isSecureApiEnabled } from '@/lib/config'
import { apiFetch } from '@/lib/apiClient'
import { demoStore } from './demoStore'
import type { Automation } from '@/types'

type Unsubscribe = () => void

function poll(load: () => Promise<void>, ms = 8000): Unsubscribe {
  let cancelled = false
  const run = async () => {
    if (cancelled) return
    try {
      await load()
    } catch {
      /* ignore */
    }
  }
  void run()
  const id = window.setInterval(() => void run(), ms)
  return () => {
    cancelled = true
    window.clearInterval(id)
  }
}

export function subscribeAutomations(
  homeId: string,
  onData: (automations: Automation[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  if (isDemoMode) {
    onData(demoStore.listAutomations(homeId))
    return () => undefined
  }

  if (!isSecureApiEnabled()) {
    onData([])
    return () => undefined
  }

  return poll(async () => {
    try {
      const res = await apiFetch<{ automations: Automation[] }>(
        `/api/automations?homeId=${encodeURIComponent(homeId)}`,
      )
      onData(res.automations ?? [])
    } catch (e) {
      onError?.(e instanceof Error ? e : new Error('Failed to load automations'))
    }
  })
}

export async function setAutomationEnabled(
  automationId: string,
  enabled: boolean,
): Promise<Automation | null> {
  if (isDemoMode) {
    return demoStore.setAutomationEnabled(automationId, enabled)
  }

  if (!isSecureApiEnabled()) {
    throw new Error('Secure API is not available')
  }

  const res = await apiFetch<{ automation: Automation }>(
    `/api/automations?id=${encodeURIComponent(automationId)}`,
    { method: 'PATCH', json: { enabled } },
  )
  return res.automation
}

export async function createAutomation(
  homeId: string,
  data: Pick<Automation, 'name' | 'trigger' | 'actions' | 'enabled'>,
): Promise<Automation> {
  if (isDemoMode) {
    return demoStore.createAutomation(homeId, data)
  }

  throw new Error(
    'Creating automations via API is not exposed yet. Add them in Firestore with Admin, or use demo mode.',
  )
}
