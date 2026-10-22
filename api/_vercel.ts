import type { VercelRequest, VercelResponse } from '@vercel/node'

/**
 * Lazy-loads the heavy handler (Clerk + Firebase Admin) so route modules boot cleanly.
 */
export async function runApi(
  req: VercelRequest,
  res: VercelResponse,
  path: string,
): Promise<void> {
  try {
    const { handleApiRequest } = await import('../server/lib/handler')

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
    const message =
      e instanceof Error
        ? e.message
        : typeof e === 'string'
          ? e
          : 'API function failed'
    // Clerk sometimes returns this opaque string — surface a clearer hint
    const hint =
      /server error has occurred/i.test(message)
        ? 'Clerk rejected the session token. Confirm CLERK_SECRET_KEY matches this Clerk app, and that https://automation-nexus.vercel.app is allowed in Clerk Domains.'
        : 'Check Vercel function logs. Confirm FIREBASE_SERVICE_ACCOUNT_JSON is valid minified JSON.'

    console.error('[api]', path, message)
    res.status(500).json({ error: message, hint })
  }
}
