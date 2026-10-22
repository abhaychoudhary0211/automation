import type { VercelRequest, VercelResponse } from '@vercel/node'
import { runApi } from '../_vercel'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  const id = String(req.query.id ?? '')
  await runApi(req, res, `/api/automations/${id}`)
}
