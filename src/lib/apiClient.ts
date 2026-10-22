export class ApiError extends Error {
  status: number
  missing?: string[]

  constructor(status: number, message: string, missing?: string[]) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.missing = missing
  }
}

type TokenGetter = () => Promise<string | null>

let tokenGetter: TokenGetter | null = null

export function setApiTokenGetter(getter: TokenGetter | null) {
  tokenGetter = getter
}

/** Always returns a human-readable string (never "[object Object]"). */
export function formatErrorMessage(err: unknown, fallback = 'Something went wrong'): string {
  if (typeof err === 'string' && err.trim()) return err
  if (err instanceof Error && err.message && err.message !== '[object Object]') {
    return err.message
  }
  if (err && typeof err === 'object') {
    const o = err as Record<string, unknown>
    if (typeof o.message === 'string' && o.message !== '[object Object]') return o.message
    if (typeof o.error === 'string') return o.error
    if (o.error && typeof o.error === 'object') {
      const nested = o.error as Record<string, unknown>
      if (typeof nested.message === 'string') return nested.message
    }
    if (Array.isArray(o.missing) && o.missing.length) {
      return `Missing server configuration: ${o.missing.join(', ')}`
    }
    try {
      const json = JSON.stringify(err)
      if (json && json !== '{}' && json !== 'null') return json
    } catch {
      /* ignore */
    }
  }
  return fallback
}

function extractApiError(data: unknown, status: number): string {
  if (!data || typeof data !== 'object') {
    return `Request failed (${status})`
  }
  const o = data as Record<string, unknown>
  const parts: string[] = []
  if (typeof o.error === 'string') parts.push(o.error)
  else if (o.error && typeof o.error === 'object') {
    const nested = o.error as Record<string, unknown>
    if (typeof nested.message === 'string') parts.push(nested.message)
  }
  if (typeof o.hint === 'string') parts.push(o.hint)
  if (typeof o.message === 'string' && !parts.includes(o.message)) parts.push(o.message)
  if (Array.isArray(o.missing) && o.missing.length) {
    parts.push(`Missing: ${o.missing.join(', ')}`)
  }
  return parts.filter(Boolean).join(' — ') || `Request failed (${status})`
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

  let res: Response
  try {
    res = await fetch(path, {
      ...init,
      headers,
      body: init.json !== undefined ? JSON.stringify(init.json) : init.body,
    })
  } catch (e) {
    throw new ApiError(
      0,
      formatErrorMessage(e, 'Network error — is the API reachable?'),
    )
  }

  const rawText = await res.text()
  let data: unknown = {}
  if (rawText) {
    try {
      data = JSON.parse(rawText) as unknown
    } catch {
      // Vercel platform crash page is plain text: "A server error has occurred"
      if (/FUNCTION_INVOCATION_FAILED|A server error has occurred/i.test(rawText)) {
        data = {
          error: 'API function crashed on Vercel (FUNCTION_INVOCATION_FAILED)',
          hint: 'Open Vercel → Deployments → Functions → /api/homes → Logs for the real stack trace.',
        }
      } else {
        data = { error: rawText.slice(0, 200) || `Request failed (${res.status})` }
      }
    }
  }

  if (!res.ok) {
    const msg = extractApiError(data, res.status)
    const missing =
      data && typeof data === 'object' && Array.isArray((data as { missing?: unknown }).missing)
        ? ((data as { missing: string[] }).missing)
        : undefined
    throw new ApiError(res.status, msg, missing)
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
