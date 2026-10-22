export class ApiError extends Error {
  status: number
  missing?: string[]

  constructor(status: number, message: string, missing?: string[]) {
    super(message)
    this.status = status
    this.missing = missing
  }
}

type TokenGetter = () => Promise<string | null>

let tokenGetter: TokenGetter | null = null

export function setApiTokenGetter(getter: TokenGetter | null) {
  tokenGetter = getter
}

export async function apiFetch<T>(
  path: string,
  init: RequestInit & { json?: unknown } = {},
): Promise<T> {
  const headers = new Headers(init.headers)
  headers.set('Accept', 'application/json')

  if (init.json !== undefined) {
    headers.set('Content-Type', 'application/json')
  }

  if (tokenGetter) {
    const token = await tokenGetter()
    if (token) headers.set('Authorization', `Bearer ${token}`)
  }

  const res = await fetch(path, {
    ...init,
    headers,
    body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
  })

  const data = (await res.json().catch(() => ({}))) as {
    error?: string
    missing?: string[]
    hint?: string
  }

  if (!res.ok) {
    const msg = [data.error, data.hint].filter(Boolean).join(' — ') || `Request failed (${res.status})`
    throw new ApiError(res.status, msg, data.missing)
  }

  return data as T
}

export type HealthResponse = {
  ok: boolean
  service: string
  missing: string[]
  note?: string
  mqttConfigured?: boolean
  mqttClaim?: string
}

export function fetchHealth() {
  return apiFetch<HealthResponse>('/api/health')
}
