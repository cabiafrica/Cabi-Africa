import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import formidable from 'formidable';
import fs from 'fs';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { enforceRateLimit } from '@/lib/registrationSecurity';
import {
    deleteStoredFiles,
    savePrivateDocument,
    verifyMagicBytes,
} from '@/lib/documentStorage';

export const config = {
    api: {
        bodyParser: false,
    },
};

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB
const MAX_TOTAL_FILE_SIZE_BYTES = 20 * 1024 * 1024; // 20MB
const MAX_FILES = 6;
const PLATE_REGEX = /^[A-Z0-9\s-]{4,16}$/;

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
    const savedDiskPaths: string[] = [];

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
        const normalizedTaxiTier = taxiTier === 'COMFORT' || taxiTier === 'LITE' ? 'STANDARD' : taxiTier;
        const validType = ['STANDARD', 'PREMIUM', 'XL', 'BODA'].includes(normalizedTaxiTier) ? normalizedTaxiTier : 'STANDARD';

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

        let parsedInsuranceExpiry: Date | null = null;
        if (insuranceExpiry) {
            parsedInsuranceExpiry = new Date(insuranceExpiry);
            if (Number.isNaN(parsedInsuranceExpiry.getTime())) {
                return res.status(400).json({ message: 'Invalid insurance expiry date.' });
            }
        }

        // Enforce mandatory logbook document on backend
        const rawLogbook = files.logbookImage;
        const logbookFile = Array.isArray(rawLogbook) ? rawLogbook[0] : rawLogbook;
        if (!logbookFile) {
            return res.status(400).json({ message: 'Vehicle logbook document is required.' });
        }

        // Validate MIME + magic bytes for ALL uploaded files BEFORE persisting anything
        for (const [key, fileList] of Object.entries(files)) {
            const arr = Array.isArray(fileList) ? fileList : [fileList];
            for (const f of arr) {
                if (!f) continue;
                const sig = await verifyMagicBytes(f.filepath, f.mimetype || '');
                if (!sig.valid) {
                    return res.status(400).json({
                        message:
                            sig.reason === 'INVALID_FILE_SIGNATURE'
                                ? `File content for ${key} does not match its declared format. Upload a valid JPEG, PNG, WebP, or PDF.`
                                : `Unsupported file format for ${key}. Allowed: JPEG, PNG, WebP, or PDF.`,
                    });
                }
            }
        }

        // Resolve driverProfile and fleetManager strictly from authenticated caller (unless ADMIN/SUPER_ADMIN)
        const callerId = String(caller.sub || caller.id || '').trim();
        const callerRole = (caller.role || '').toUpperCase();
        const isAdmin = callerRole === 'ADMIN' || callerRole === 'SUPER_ADMIN';
        let driverProfileId = isAdmin ? getValue('driverProfileId') : undefined;
        let fleetManagerId = isAdmin ? getValue('fleetManagerId') : undefined;
        let assignSecondaryDriverProfileId: string | undefined;

        const [callerUser, callerFleetManager] = callerId
            ? await Promise.all([
                  prisma.user.findUnique({
                      where: { id: callerId },
                      include: {
                          driverProfile: { include: { vehicles: { select: { id: true } } } },
                      },
                  }),
                  prisma.fleetManager
                      .findUnique({ where: { userId: callerId }, select: { id: true } })
                      .catch(() => null),
              ])
            : [null, null];

        if (!driverProfileId && callerUser?.driverProfile?.id) {
            // Vehicle.driverProfileId is 1-to-1 unique; if driver already owns a primary vehicle, register additional vehicles under FleetManager + VehicleDriver
            if (callerUser.driverProfile.vehicles) {
                assignSecondaryDriverProfileId = callerUser.driverProfile.id;
            } else {
                driverProfileId = callerUser.driverProfile.id;
            }
        }

        if (!fleetManagerId && callerFleetManager?.id) {
            fleetManagerId = callerFleetManager.id;
        }

        // Ensure vehicle owners / fleet managers / multi-car drivers always get a valid FleetManager owner link (never orphan a vehicle!)
        if (!driverProfileId && !fleetManagerId && callerId && (prisma as any)?.fleetManager?.upsert) {
            const fm = await prisma.fleetManager.upsert({
                where: { userId: callerId },
                update: {},
                create: {
                    userId: callerId,
                    companyName: ownerName || callerUser?.fullName || null,
                    phone: ownerPhone || callerUser?.phone || null,
                },
            });
            fleetManagerId = fm.id;
        }

        // Reject duplicate vehicle plate ownership before saving files
        const existingVehicle = await prisma.vehicle.findUnique({
            where: { plateNumber: licensePlate },
        });
        if (existingVehicle) {
            return res.status(409).json({
                message: 'A vehicle with this license plate is already registered on Cabi Africa.',
            });
        }

        // Save validated files into private persistent storage (outside public/)
        const ownerId = caller.sub || caller.id || 'driver';
        const getFileUrl = async (key: string): Promise<string | null> => {
            const uploadedFile = files[key];
            if (!uploadedFile) return null;
            const f = (Array.isArray(uploadedFile) ? uploadedFile[0] : uploadedFile) as formidable.File;
            const stored = await savePrivateDocument(f, {
                category: 'vehicles',
                ownerId,
                docType: key,
            });
            savedDiskPaths.push(stored.diskPath);
            return stored.url;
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
                ...(fleetManagerId ? { fleetManagerId } : {}),
                make: make.slice(0, 64),
                model: model.slice(0, 64),
                year: parsedYear,
                color: color?.slice(0, 32) || null,
                plateNumber: licensePlate,
                type: validType as any,
                logbookNumber: logbookNumber?.slice(0, 64) || null,
                insurancePolicyNumber: insurancePolicyNumber?.slice(0, 64) || null,
                insuranceExpiry: parsedInsuranceExpiry,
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

        if (assignSecondaryDriverProfileId && (prisma as any)?.vehicleDriver?.create) {
            await prisma.vehicleDriver
                .create({
                    data: {
                        vehicleId: vehicle.id,
                        driverProfileId: assignSecondaryDriverProfileId,
                        isActive: true,
                    },
                })
                .catch(() => null);
        }

        return res.status(201).json({ success: true, vehicle });
    } catch (error: any) {
        // Roll back any persisted files so failed DB writes never leave orphaned documents on disk
        if (savedDiskPaths.length > 0) {
            await deleteStoredFiles(savedDiskPaths);
        }

        if (error?.message === 'UNSUPPORTED_MIME') {
            return res.status(400).json({ message: 'Unsupported file format. Allowed: JPEG, PNG, WebP, or PDF.' });
        }
        if (error?.message === 'INVALID_FILE_SIGNATURE') {
            return res.status(400).json({ message: 'File content does not match its declared format. Upload a valid JPEG, PNG, WebP, or PDF.' });
        }
        if (error?.code === 1009 || error?.httpCode === 413) {
            return res.status(413).json({ message: 'Uploaded files exceed the 5MB per-file / 20MB total limit.' });
        }
        if (error?.code === 'P2002') {
            return res.status(409).json({ message: 'A vehicle with this license plate or logbook number already exists.' });
        }
        console.error('Vehicle Registration error:', error?.message || error);
        return res.status(503).json({ message: 'Unable to register vehicle right now. Please try again shortly.' });
    } finally {
        await Promise.all(tempFiles.map((fp) => fs.promises.unlink(fp).catch(() => undefined)));
    }
}
