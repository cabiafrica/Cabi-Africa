import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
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

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
const MAX_TOTAL_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20MB
const MAX_FILES = 6;
const PLATE_REGEX = /^[A-Z0-9\s-]{4,16}$/;

const saveValidatedFile = async (file: formidable.File): Promise<string> => {
    const mime = (file.mimetype || '').toLowerCase();
    const safeExt = MIME_TO_EXT[mime];
    if (!safeExt) {
        throw new Error('UNSUPPORTED_MIME');
    }

    const uploadDir = path.join(process.cwd(), 'public', 'uploads', 'vehicles');
    if (!fs.existsSync(uploadDir)) {
        fs.mkdirSync(uploadDir, { recursive: true });
    }

    // Never trust client originalFilename or extension (prevents Stored XSS / .html / .svg upload)
    const filename = `${Date.now()}_${crypto.randomUUID().slice(0, 12)}${safeExt}`;
    const newPath = path.join(uploadDir, filename);

    await fs.promises.copyFile(file.filepath, newPath);
    return `/uploads/vehicles/${filename}`;
};

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ message: 'Method not allowed' });
    }

    if (!enforceRateLimit(req, res, 'vehicle-register', 10, 15 * 60 * 1000)) {
        return;
    }

    // Require authenticated caller (blocks anonymous arbitrary file upload & IDOR)
    const caller = requireAuth(req, res);
    if (!caller) {
        return;
    }

    const tempFiles: string[] = [];

    try {
        const form = formidable({
            maxFiles: MAX_FILES,
            maxFileSize: MAX_FILE_SIZE_BYTES,
            maxTotalFileSize: MAX_TOTAL_FILE_SIZE_BYTES,
            allowEmptyFiles: false,
        });
        const [fields, files] = await form.parse(req);

        Object.values(files).forEach((fileList) => {
            const arr = Array.isArray(fileList) ? fileList : [fileList];
            arr.forEach((f) => {
                if (f?.filepath) tempFiles.push(f.filepath);
            });
        });

        const getValue = (key: string): string | undefined => {
            const val = fields[key];
            const first = Array.isArray(val) ? val[0] : val;
            return typeof first === 'string' ? first.trim() : undefined;
        };

        const make = getValue('make');
        const model = getValue('model');
        const yearRaw = getValue('year');
        const color = getValue('color');
        const licensePlate = (getValue('licensePlate') || '').toUpperCase();
        const logbookNumber = getValue('logbookNumber');
        const insurancePolicyNumber = getValue('insurancePolicyNumber');
        const insuranceExpiry = getValue('insuranceExpiry');
        const vehicleUse = getValue('vehicleUse');
        const insuranceType = getValue('insuranceType');
        const ownerName = getValue('ownerName') || getValue('primaryContactName');
        const ownerPhone = getValue('ownerPhone') || getValue('primaryContactPhone');
        const capacity = getValue('capacity');
        const taxiTier = (getValue('taxiTier') || 'STANDARD').toUpperCase();
        const vehicleCategory = getValue('vehicleCategory') || 'Sedan';
        const isPsvCab = getValue('isPsvCab') !== 'false';
        const validType = ['STANDARD', 'COMFORT', 'PREMIUM', 'XL', 'BODA'].includes(taxiTier) ? taxiTier : 'STANDARD';

        if (!make || !model || !yearRaw || !licensePlate) {
            return res.status(400).json({ message: 'Missing required vehicle fields (make, model, year, licensePlate).' });
        }

        if (!PLATE_REGEX.test(licensePlate)) {
            return res.status(400).json({ message: 'Invalid vehicle license plate format.' });
        }

        const parsedYear = parseInt(yearRaw, 10);
        const currentYear = new Date().getFullYear();
        if (!Number.isInteger(parsedYear) || parsedYear < 1990 || parsedYear > currentYear + 1) {
            return res.status(400).json({ message: `Vehicle year must be between 1990 and ${currentYear + 1}.` });
        }

        // Validate all uploaded MIME types BEFORE saving any files
        for (const [key, fileList] of Object.entries(files)) {
            const arr = Array.isArray(fileList) ? fileList : [fileList];
            for (const f of arr) {
                if (!f) continue;
                const mime = (f.mimetype || '').toLowerCase();
                if (!MIME_TO_EXT[mime]) {
                    return res.status(400).json({
                        message: `Unsupported file format for ${key}. Allowed: JPEG, PNG, WebP, or PDF.`,
                    });
                }
            }
        }

        // Resolve driverProfile strictly from authenticated caller (unless ADMIN/SUPER_ADMIN)
        const callerRole = (caller.role || '').toUpperCase();
        const isAdmin = callerRole === 'ADMIN' || callerRole === 'SUPER_ADMIN';
        let driverProfileId = isAdmin ? getValue('driverProfileId') : undefined;

        if (!driverProfileId) {
            const callerUser = await prisma.user.findUnique({
                where: { id: caller.sub || caller.id || '' },
                include: { driverProfile: true },
            });
            driverProfileId = callerUser?.driverProfile?.id;
        }

        // Reject duplicate vehicle plate ownership
        const existingVehicle = await prisma.vehicle.findUnique({
            where: { plateNumber: licensePlate },
        });
        if (existingVehicle) {
            return res.status(409).json({
                message: 'A vehicle with this license plate is already registered on Cabi Africa.',
            });
        }

        // Save validated files
        const getFileUrl = async (key: string) => {
            const uploadedFile = files[key];
            if (uploadedFile) {
                const f = (Array.isArray(uploadedFile) ? uploadedFile[0] : uploadedFile) as formidable.File;
                return await saveValidatedFile(f);
            }
            return null;
        };

        const insuranceCertificateUrl = await getFileUrl('insuranceCertificate');
        const logbookImageUrl = await getFileUrl('logbookImage');
        const inspectionReportUrl = await getFileUrl('inspectionReport');
        const frontPhotoUrl = await getFileUrl('vehiclePhotoFront');
        const backPhotoUrl = await getFileUrl('vehiclePhotoBack');
        const sidePhotoUrl = await getFileUrl('vehiclePhotoSide');

        let capacityUnit = 'PASSENGERS';
        if (vehicleUse === 'COMMERCIAL') {
            capacityUnit = 'TONS';
        }

        const vehicle = await prisma.vehicle.create({
            data: {
                ...(driverProfileId ? { driverProfileId } : {}),
                make: make.slice(0, 64),
                model: model.slice(0, 64),
                year: parsedYear,
                color: color?.slice(0, 32) || null,
                plateNumber: licensePlate,
                type: validType as any,
                logbookNumber: logbookNumber?.slice(0, 64) || null,
                insurancePolicyNumber: insurancePolicyNumber?.slice(0, 64) || null,
                insuranceExpiry: insuranceExpiry ? new Date(insuranceExpiry) : null,
                usage: (vehicleUse || (isPsvCab ? 'TAXI' : 'PRIVATE')) as any,
                insuranceType: (insuranceType || (isPsvCab ? 'PSV' : 'PRIVATE')) as any,
                ownerName: ownerName ? `${ownerName.slice(0, 80)} (${vehicleCategory})` : vehicleCategory,
                ownerPhone: ownerPhone?.slice(0, 32) || null,
                capacity: capacity ? parseFloat(capacity) : null,
                capacityUnit,
                insuranceCertificateUrl,
                logbookImageUrl,
                inspectionReportUrl,
                frontPhotoUrl,
                backPhotoUrl,
                sidePhotoUrl,
            } as any,
        });

        return res.status(201).json({ success: true, vehicle });
    } catch (error: any) {
        if (error?.message === 'UNSUPPORTED_MIME') {
            return res.status(400).json({ message: 'Unsupported file format. Allowed: JPEG, PNG, WebP, or PDF.' });
        }
        if (error?.code === 1009 || error?.httpCode === 413) {
            return res.status(413).json({ message: 'Uploaded files exceed the 5MB per-file / 20MB total limit.' });
        }
        if (error?.code === 'P2002') {
            return res.status(409).json({ message: 'A vehicle with this license plate already exists.' });
        }
        console.error('Vehicle Registration error:', error?.message || error);
        return res.status(503).json({ message: 'Unable to register vehicle right now. Please try again shortly.' });
    } finally {
        await Promise.all(tempFiles.map((fp) => fs.promises.unlink(fp).catch(() => undefined)));
    }
}
