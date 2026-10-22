import type { VercelRequest, VercelResponse } from '@vercel/node'
import { runApi } from '../_vercel'

export default async function handler(req: VercelRequest, res: VercelResponse) {
  await runApi(req, res, '/api/automations')
}
