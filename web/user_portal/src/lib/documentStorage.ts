import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type formidable from 'formidable';

export type DocumentCategory = 'driver-docs' | 'vehicles' | 'claims' | 'orgs' | 'profiles';

export const ALLOWED_DOCUMENT_CATEGORIES = new Set<DocumentCategory>([
    'driver-docs',
    'vehicles',
    'claims',
    'orgs',
    'profiles',
]);

export const MIME_TO_EXT: Record<string, string> = {
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/png': '.png',
    'image/webp': '.webp',
    'application/pdf': '.pdf',
};

export const EXT_TO_MIME: Record<string, string> = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.webp': 'image/webp',
    '.pdf': 'application/pdf',
};

const SAFE_FILENAME_REGEX = /^[a-zA-Z0-9._-]{6,160}$/;

/**
 * Resolves the persistent private document storage directory (OUTSIDE public/).
 * In Docker production, UPLOAD_STORAGE_DIR=/data/uploads is backed by a named volume.
 */
export function getUploadStorageRoot(): string {
    if (process.env.UPLOAD_STORAGE_DIR && process.env.UPLOAD_STORAGE_DIR.trim()) {
        return path.resolve(process.env.UPLOAD_STORAGE_DIR.trim());
    }
    return path.resolve(process.cwd(), 'data', 'uploads');
}

export function sanitizeOwnerPrefix(ownerId?: string | null): string {
    const cleaned = String(ownerId || 'anon')
        .replace(/[^a-zA-Z0-9-]/g, '')
        .slice(0, 16);
    return cleaned || 'anon';
}

export function sanitizeDocType(docType?: string | null): string {
    const cleaned = String(docType || 'doc')
        .replace(/[^a-zA-Z0-9-]/g, '')
        .slice(0, 24);
    return cleaned || 'doc';
}

/**
 * Reads the first 12 bytes of a file and verifies its magic-byte signature matches the declared MIME type.
 * Blocks MIME-header spoofing (e.g. HTML/SVG/JS masquerading as image/png or application/pdf).
 */
export async function verifyMagicBytes(
    filePath: string,
    declaredMime: string
): Promise<{ valid: boolean; safeExt?: string; reason?: string }> {
    const mime = (declaredMime || '').toLowerCase();
    const safeExt = MIME_TO_EXT[mime];
    if (!safeExt) {
        return { valid: false, reason: 'UNSUPPORTED_MIME' };
    }

    const handle = await fs.promises.open(filePath, 'r');
    try {
        const buffer = Buffer.alloc(12);
        const { bytesRead } = await handle.read(buffer, 0, 12, 0);
        if (bytesRead < 4) {
            return { valid: false, reason: 'INVALID_FILE_SIGNATURE' };
        }

        if (safeExt === '.jpg') {
            const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
            return isJpeg ? { valid: true, safeExt } : { valid: false, reason: 'INVALID_FILE_SIGNATURE' };
        }

        if (safeExt === '.png') {
            const isPng =
                bytesRead >= 8 &&
                buffer[0] === 0x89 &&
                buffer[1] === 0x50 &&
                buffer[2] === 0x4e &&
                buffer[3] === 0x47 &&
                buffer[4] === 0x0d &&
                buffer[5] === 0x0a &&
                buffer[6] === 0x1a &&
                buffer[7] === 0x0a;
            return isPng ? { valid: true, safeExt } : { valid: false, reason: 'INVALID_FILE_SIGNATURE' };
        }

        if (safeExt === '.webp') {
            const isWebp =
                bytesRead >= 12 &&
                buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
                buffer.subarray(8, 12).toString('ascii') === 'WEBP';
            return isWebp ? { valid: true, safeExt } : { valid: false, reason: 'INVALID_FILE_SIGNATURE' };
        }

        if (safeExt === '.pdf') {
            const isPdf = bytesRead >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-';
            return isPdf ? { valid: true, safeExt } : { valid: false, reason: 'INVALID_FILE_SIGNATURE' };
        }

        return { valid: false, reason: 'UNSUPPORTED_MIME' };
    } finally {
        await handle.close();
    }
}

export interface StoredDocumentResult {
    url: string;
    diskPath: string;
    filename: string;
}

/**
 * Validates MIME + magic bytes and writes a file into private persistent storage.
 * Returns an authenticated API URL (`/api/documents/<category>/<filename>`) instead of a public path.
 */
export async function savePrivateDocument(
    file: formidable.File,
    options: {
        category: DocumentCategory;
        ownerId?: string | null;
        docType?: string | null;
    }
): Promise<StoredDocumentResult> {
    if (!ALLOWED_DOCUMENT_CATEGORIES.has(options.category)) {
        throw new Error('INVALID_CATEGORY');
    }

    const sigCheck = await verifyMagicBytes(file.filepath, file.mimetype || '');
    if (!sigCheck.valid || !sigCheck.safeExt) {
        throw new Error(sigCheck.reason || 'UNSUPPORTED_MIME');
    }

    const storageDir = path.join(getUploadStorageRoot(), options.category);
    await fs.promises.mkdir(storageDir, { recursive: true });

    const ownerPrefix = sanitizeOwnerPrefix(options.ownerId);
    const docPrefix = sanitizeDocType(options.docType);
    const filename = `${ownerPrefix}_${docPrefix}_${Date.now()}_${crypto.randomUUID().slice(0, 8)}${sigCheck.safeExt}`;
    const diskPath = path.join(storageDir, filename);

    await fs.promises.copyFile(file.filepath, diskPath);

    return {
        url: `/api/documents/${options.category}/${filename}`,
        diskPath,
        filename,
    };
}

/**
 * Rollback helper to remove already-saved files if a subsequent DB transaction fails.
 */
export async function deleteStoredFiles(diskPaths: string[]): Promise<void> {
    await Promise.all(
        diskPaths.map((p) => (p ? fs.promises.unlink(p).catch(() => undefined) : Promise.resolve()))
    );
}

/**
 * Resolves a stored document safely, preventing path traversal and rejecting unknown extensions.
 */
export function resolveStoredDocumentPath(
    category: string,
    filename: string
): { diskPath: string; contentType: string; ownerPrefix: string } | null {
    if (!ALLOWED_DOCUMENT_CATEGORIES.has(category as DocumentCategory)) {
        return null;
    }
    if (!SAFE_FILENAME_REGEX.test(filename) || filename.includes('..')) {
        return null;
    }

    const ext = path.extname(filename).toLowerCase();
    const contentType = EXT_TO_MIME[ext];
    if (!contentType) {
        return null;
    }

    const categoryDir = path.resolve(getUploadStorageRoot(), category);
    const resolved = path.resolve(categoryDir, filename);
    if (!resolved.startsWith(categoryDir + path.sep)) {
        return null;
    }

    const ownerPrefix = filename.split('_')[0] || '';
    return { diskPath: resolved, contentType, ownerPrefix };
}
