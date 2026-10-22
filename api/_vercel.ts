import type { VercelRequest, VercelResponse } from '@vercel/node'
import { handleApiRequest } from '../server/lib/handler'

/** Shared adapter for explicit /api/* routes (files starting with _ are not public routes). */
export async function runApi(
  req: VercelRequest,
  res: VercelResponse,
  path: string,
): Promise<void> {
  try {
    const query: Record<string, string | string[] | undefined> = {}
    for (const [k, v] of Object.entries(req.query ?? {})) {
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
    const message = e instanceof Error ? e.message : 'API function failed'
    console.error('[api]', path, message)
    res.status(500).json({
      error: message,
      hint: 'Check Vercel function logs and server env vars.',
    })
  }
}
