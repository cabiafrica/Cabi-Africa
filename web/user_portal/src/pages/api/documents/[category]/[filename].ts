import type { NextApiRequest, NextApiResponse } from 'next';
import fs from 'fs';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { enforceRateLimit } from '@/lib/registrationSecurity';
import { resolveStoredDocumentPath, sanitizeOwnerPrefix } from '@/lib/documentStorage';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'GET, OPTIONS')) {
        return;
    }

    if (req.method !== 'GET') {
        return res.status(405).json({ success: false, message: 'Method not allowed' });
    }

    if (!enforceRateLimit(req, res, 'document-download', 60, 15 * 60 * 1000)) {
        return;
    }

    const caller = requireAuth(req, res);
    if (!caller) {
        return;
    }

    const rawCategory = Array.isArray(req.query.category) ? req.query.category[0] : req.query.category;
    const rawFilename = Array.isArray(req.query.filename) ? req.query.filename[0] : req.query.filename;

    if (!rawCategory || !rawFilename) {
        return res.status(400).json({ success: false, message: 'Document path is required.' });
    }

    const resolved = resolveStoredDocumentPath(rawCategory, rawFilename);
    if (!resolved) {
        return res.status(400).json({ success: false, message: 'Invalid document path.' });
    }

    const callerRole = String(caller.role || '').toUpperCase();
    const isAdmin = callerRole === 'ADMIN' || callerRole === 'SUPER_ADMIN';
    const callerPrefix = sanitizeOwnerPrefix(caller.sub || caller.id);

    // Ownership enforcement: non-admin users may only access documents they uploaded
    if (!isAdmin && resolved.ownerPrefix !== callerPrefix) {
        return res.status(403).json({
            success: false,
            message: 'Forbidden: you are not authorized to view this document.',
        });
    }

    try {
        const stat = await fs.promises.stat(resolved.diskPath);
        if (!stat.isFile()) {
            return res.status(404).json({ success: false, message: 'Document not found.' });
        }

        res.setHeader('Content-Type', resolved.contentType);
        res.setHeader('Content-Length', String(stat.size));
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Cache-Control', 'private, no-store, max-age=0');
        res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
        res.setHeader('Content-Disposition', `inline; filename="${rawFilename}"`);

        const stream = fs.createReadStream(resolved.diskPath);
        stream.on('error', () => {
            if (!res.headersSent) {
                res.status(500).json({ success: false, message: 'Failed to read document.' });
            } else {
                res.end();
            }
        });
        stream.pipe(res);
    } catch (error: any) {
        if (error?.code === 'ENOENT') {
            return res.status(404).json({ success: false, message: 'Document not found.' });
        }
        console.error('Document streaming error:', error?.message || error);
        return res.status(500).json({ success: false, message: 'Unable to retrieve document.' });
    }
}
