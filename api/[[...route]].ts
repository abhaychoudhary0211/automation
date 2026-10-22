import type { VercelRequest, VercelResponse } from '@vercel/node'
import { handleApiRequest } from '../server/lib/handler'

/**
 * Catch-all Vercel serverless entry for /api/*
 * Auth: Clerk JWT. Data: Firebase Admin (credentials never sent to the browser).
 */
export default async function handler(req: VercelRequest, res: VercelResponse) {
  try {
    const routeParam = req.query.route
    const routeParts = Array.isArray(routeParam)
      ? routeParam.map(String)
      : typeof routeParam === 'string'
        ? [routeParam]
        : []

    let path =
      routeParts.length > 0
        ? `/api/${routeParts.join('/')}`
        : (req.url ?? '/api').split('?')[0] || '/api'

    if (!path.startsWith('/api')) {
      path = path === '/' ? '/api' : `/api${path.startsWith('/') ? path : `/${path}`}`
    }
    if (path.length > 1 && path.endsWith('/')) path = path.slice(0, -1)

    const query: Record<string, string | string[] | undefined> = {}
    for (const [k, v] of Object.entries(req.query ?? {})) {
      if (k === 'route') continue
      query[k] = v as string | string[] | undefined
    }

    const authHeader = req.headers.authorization
    const result = await handleApiRequest({
      method: (req.method ?? 'GET').toUpperCase(),
      path,
      authHeader: Array.isArray(authHeader) ? authHeader[0] : authHeader,
      query,
      body: req.body,
    })

    res.status(result.status).json(result.body)
  } catch (e) {
    const message = e instanceof Error ? e.message : typeof e === 'string' ? e : 'API function failed'
    console.error('[api]', message)
    res.status(500).json({
      error: message,
      hint: 'Check Vercel function logs. Ensure CLERK_SECRET_KEY and FIREBASE_SERVICE_ACCOUNT_JSON are set.',
    })
  }
}
