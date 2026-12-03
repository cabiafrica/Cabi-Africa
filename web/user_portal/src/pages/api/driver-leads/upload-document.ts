import type { NextApiRequest, NextApiResponse } from 'next';
import formidable from 'formidable';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { enforceRateLimit } from '@/lib/registrationSecurity';

export const config = {
    api: {
        bodyParser: false,
    },
};

const MIME_TO_EXT: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'application/pdf': '.pdf',
};

const ALLOWED_DOC_TYPES = new Set([
    'nationalId',
    'drivingLicense',
    'psvBadge',
    'passportPhoto',
    'vehiclePhotos',
    'logbook',
    'insurance',
    'inspection',
]);

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ success: false, message: 'Method not allowed' });
    }

    if (!enforceRateLimit(req, res, 'driver-doc-upload', 25, 15 * 60 * 1000)) {
        return;
    }

    // Require signed JWT (Step 1 onboardingToken or authenticated user session)
    const caller = requireAuth(req, res);
    if (!caller) {
        return;
    }

    const tempFiles: string[] = [];

    try {
        const form = formidable({
            maxFiles: 1,
            maxFileSize: MAX_FILE_SIZE_BYTES,
            allowEmptyFiles: false,
        });
        const [fields, files] = await form.parse(req);

        Object.values(files).forEach((fileList) => {
            const arr = Array.isArray(fileList) ? fileList : [fileList];
            arr.forEach((f) => {
                if (f?.filepath) tempFiles.push(f.filepath);
            });
        });

        const rawDocType = fields.documentType;
        const docType = (Array.isArray(rawDocType) ? rawDocType[0] : rawDocType || 'document').trim();
        const safeDocType = ALLOWED_DOC_TYPES.has(docType) ? docType : 'document';

        const rawFile = files.file;
        const uploadedFile = Array.isArray(rawFile) ? rawFile[0] : rawFile;

        if (!uploadedFile) {
            return res.status(400).json({
                success: false,
                message: 'No document file was provided.',
            });
        }

        const mime = (uploadedFile.mimetype || '').toLowerCase();
        const safeExt = MIME_TO_EXT[mime];
        if (!safeExt) {
            return res.status(400).json({
                success: false,
                message: 'Unsupported file type. Only JPEG, PNG, WEBP, and PDF files are allowed.',
            });
        }

        const uploadDir = path.join(process.cwd(), 'public', 'uploads', 'driver-docs');
        if (!fs.existsSync(uploadDir)) {
            fs.mkdirSync(uploadDir, { recursive: true });
        }

        const userPrefix = String(caller.sub || caller.id || 'driver')
            .replace(/[^a-zA-Z0-9_-]/g, '')
            .slice(0, 12);
        const filename = `${userPrefix}_${safeDocType}_${Date.now()}_${crypto.randomUUID().slice(0, 8)}${safeExt}`;
        const destPath = path.join(uploadDir, filename);

        await fs.promises.copyFile(uploadedFile.filepath, destPath);

        return res.status(200).json({
            success: true,
            url: `/uploads/driver-docs/${filename}`,
            documentType: safeDocType,
        });
    } catch (error: any) {
        if (error?.code === 1009 || /maxFileSize/i.test(String(error?.message || ''))) {
            return res.status(413).json({
                success: false,
                message: 'File exceeds the 5MB maximum upload limit.',
            });
        }
        console.error('Driver document upload error:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to upload document. Please try again.',
        });
    } finally {
        await Promise.all(
            tempFiles.map((filePath) => fs.promises.unlink(filePath).catch(() => undefined))
        );
    }
}
