import type { NextApiRequest, NextApiResponse } from 'next';

const SAFE_KEY_PATTERN = /^[a-zA-Z0-9._-]{1,64}$/;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  const rawKey = Array.isArray(req.query.key) ? req.query.key[0] : req.query.key;
  const key = typeof rawKey === 'string' ? rawKey.trim() : '';

  if (!key || !SAFE_KEY_PATTERN.test(key)) {
    return res.status(400).json({ error: 'Invalid setting key' });
  }

  if (req.method === 'GET') {
    try {
      const base =
        process.env.DISPATCH_SERVICE_URL?.replace(/\/api\/?$/, '') ||
        (process.env.NODE_ENV === 'production'
          ? 'https://api.cabi.africa'
          : 'http://localhost:3334');
      const response = await fetch(`${base}/api/settings/system/${encodeURIComponent(key)}`);
      const data = await response.json();
      return res.status(response.ok ? 200 : response.status).json(data);
    } catch (error) {
      console.error('Settings API Error:', error);
      return res.status(500).json({ error: 'Failed to fetch settings' });
    }
  }

  return res.status(405).json({ error: 'Method not allowed' });
}
