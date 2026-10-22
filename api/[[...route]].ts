import type { VercelRequest, VercelResponse } from '@vercel/node'
import { handleApiRequest } from '../server/lib/handler'

/**
 * Catch-all Vercel serverless entry for /api/*
 * Auth: Clerk JWT. Data: Firebase Admin (credentials never sent to the browser).
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
  let path = url.pathname
  // Normalize trailing slash
  if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1)

  const query: Record<string, string | string[] | undefined> = {}
  for (const [k, v] of Object.entries(req.query ?? {})) {
    if (k === 'route') continue
    query[k] = v as string | string[] | undefined
  }
  // Also parse search params (some runtimes put them only on URL)
  url.searchParams.forEach((v, k) => {
    if (!(k in query)) query[k] = v
  })

  const authHeader = req.headers.authorization
  const result = await handleApiRequest({
    method: (req.method ?? 'GET').toUpperCase(),
    path,
    authHeader: Array.isArray(authHeader) ? authHeader[0] : authHeader,
    query,
    body: req.body,
  })

  res.status(result.status).json(result.body)
}
