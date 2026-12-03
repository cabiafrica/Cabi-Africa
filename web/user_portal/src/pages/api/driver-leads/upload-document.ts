import type { NextApiRequest, NextApiResponse } from 'next';
import formidable from 'formidable';
import fs from 'fs';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { enforceRateLimit } from '@/lib/registrationSecurity';
import { savePrivateDocument } from '@/lib/documentStorage';

export const config = {
    api: {
        bodyParser: false,
    },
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

        const stored = await savePrivateDocument(uploadedFile, {
            category: 'driver-docs',
            ownerId: caller.sub || caller.id,
            docType: safeDocType,
        });

        return res.status(200).json({
            success: true,
            url: stored.url,
            documentType: safeDocType,
        });
    } catch (error: any) {
        if (error?.message === 'UNSUPPORTED_MIME') {
            return res.status(400).json({
                success: false,
                message: 'Unsupported file type. Only JPEG, PNG, WEBP, and PDF files are allowed.',
            });
        }
        if (error?.message === 'INVALID_FILE_SIGNATURE') {
            return res.status(400).json({
                success: false,
                message: 'File content does not match its declared type. Please upload a valid JPEG, PNG, WEBP, or PDF.',
            });
        }
        if (error?.code === 1009 || error?.httpCode === 413 || /maxFileSize/i.test(String(error?.message || ''))) {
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
