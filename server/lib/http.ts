import type { VercelRequest, VercelResponse } from '@vercel/node'

export type ApiRequest = VercelRequest
export type ApiResponse = VercelResponse

export function getAuthHeader(req: ApiRequest): string | undefined {
  const h = req.headers.authorization ?? req.headers.Authorization
  return Array.isArray(h) ? h[0] : h
}

export function sendJson(res: ApiResponse, status: number, body: unknown) {
  res.status(status).json(body)
}

export function sendError(res: ApiResponse, status: number, error: string, extra?: Record<string, unknown>) {
  sendJson(res, status, { error, ...extra })
}

export async function readJsonBody<T>(req: ApiRequest): Promise<T> {
  if (req.body && typeof req.body === 'object') {
    return req.body as T
  }
  // vercel may already parse; local server may pass string
  if (typeof req.body === 'string' && req.body.length) {
    return JSON.parse(req.body) as T
  }
  return {} as T
}

export function methodNotAllowed(res: ApiResponse, allow: string[]) {
  res.setHeader('Allow', allow.join(', '))
  sendError(res, 405, 'Method not allowed')
}
