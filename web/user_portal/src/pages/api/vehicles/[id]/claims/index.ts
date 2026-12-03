import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import formidable from 'formidable';
import fs from 'fs';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { enforceRateLimit } from '@/lib/registrationSecurity';
import { deleteStoredFiles, savePrivateDocument } from '@/lib/documentStorage';

export const config = {
    api: {
        bodyParser: false,
    },
};

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5MB

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'GET, POST, OPTIONS')) {
        return;
    }

    if (req.method !== 'GET' && req.method !== 'POST') {
        return res.status(405).json({ success: false, message: 'Method not allowed' });
    }

    if (!enforceRateLimit(req, res, 'vehicle-claims', 20, 15 * 60 * 1000)) {
        return;
    }

    // Require authenticated user on both GET and POST (closes unauth Stored XSS, DoS & PII leak)
    const caller = requireAuth(req, res);
    if (!caller) {
        return;
    }

    const { id: vehicleId } = req.query;
    if (typeof vehicleId !== 'string' || !vehicleId.trim()) {
        return res.status(400).json({ success: false, message: 'Invalid vehicle ID' });
    }

    const callerId = caller.sub || caller.id || '';
    const callerRole = String(caller.role || '').toUpperCase();
    const isAdmin = callerRole === 'ADMIN' || callerRole === 'SUPER_ADMIN';

    // Verify vehicle exists and caller is authorized to view/submit claims for it
    let callerDriverProfileId: string | null = null;
    try {
        const [vehicle, callerUser] = await Promise.all([
            prisma.vehicle.findUnique({
                where: { id: vehicleId },
                include: {
                    driver_profiles: { select: { id: true, userId: true } },
                    fleetManager: { select: { id: true, userId: true } },
                    vehicleDrivers: {
                        where: { isActive: true },
                        include: { driver: { select: { id: true, userId: true } } },
                    },
                },
            }),
            prisma.user.findUnique({
                where: { id: callerId },
                include: { driverProfile: { select: { id: true } } },
            }),
        ]);

        if (!vehicle) {
            return res.status(404).json({ success: false, message: 'Vehicle not found' });
        }

        callerDriverProfileId = callerUser?.driverProfile?.id || null;
        const isPrimaryDriver = vehicle.driver_profiles?.userId === callerId;
        const isFleetOwner = vehicle.fleetManager?.userId === callerId;
        const isAssignedDriver = (vehicle.vehicleDrivers || []).some(
            (vd: any) => vd.driver?.userId === callerId
        );

        if (!isAdmin && !isPrimaryDriver && !isFleetOwner && !isAssignedDriver) {
            return res.status(403).json({
                success: false,
                message: 'Forbidden: you do not have access to this vehicle.',
            });
        }
    } catch (error: any) {
        console.error('Vehicle claim auth check error:', error?.message || error);
        return res.status(500).json({ success: false, message: 'Internal server error' });
    }

    if (req.method === 'GET') {
        try {
            const claims = await prisma.vehicleBenefitClaim.findMany({
                where: { vehicleId },
                include: {
                    benefit: true,
                    driver: {
                        include: {
                            user: {
                                select: { fullName: true, phone: true }
                            }
                        }
                    }
                },
                orderBy: { reportedAt: 'desc' }
            });

            const formattedClaims = claims.map((c: any) => ({
                ...c,
                evidenceFileUrl: c.evidenceUrl || c.evidenceFileUrl
            }));

            return res.status(200).json({ success: true, claims: formattedClaims });
        } catch (error: any) {
            console.error('Error fetching claims:', error?.message || error);
            return res.status(500).json({ success: false, message: 'Internal server error' });
        }
    }

    // POST: submit benefit claim with optional validated evidence upload
    const tempFiles: string[] = [];
    const savedDiskPaths: string[] = [];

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

        const getValue = (key: string): string | undefined => {
            const val = fields[key];
            const first = Array.isArray(val) ? val[0] : val;
            return typeof first === 'string' ? first.trim() : undefined;
        };

        const benefitId = getValue('benefitId');
        const requestedDriverId = getValue('reportedByDriverId');
        const notes = getValue('notes')?.slice(0, 1000);

        // Prevent driver spoofing: non-admin callers must submit under their own driverProfileId
        const reportedByDriverId = isAdmin
            ? requestedDriverId || callerDriverProfileId
            : callerDriverProfileId;

        if (!benefitId || !reportedByDriverId) {
            return res.status(400).json({
                success: false,
                message: 'Benefit ID and an authenticated driver profile are required.',
            });
        }

        let evidenceUrl: string | null = null;
        const uploadedFile = files.evidence;
        if (uploadedFile) {
            const f = (Array.isArray(uploadedFile) ? uploadedFile[0] : uploadedFile) as formidable.File;
            const stored = await savePrivateDocument(f, {
                category: 'claims',
                ownerId: callerId,
                docType: 'claim-evidence',
            });
            savedDiskPaths.push(stored.diskPath);
            evidenceUrl = stored.url;
        }

        const newClaim = await prisma.vehicleBenefitClaim.create({
            data: {
                vehicleId,
                benefitId,
                reportedByDriverId,
                notes: notes || null,
                evidenceUrl,
                status: 'PENDING'
            },
            include: {
                benefit: true,
                driver: {
                    include: { user: { select: { fullName: true } } }
                }
            }
        });

        const formattedClaim = {
            ...newClaim,
            evidenceFileUrl: newClaim.evidenceUrl || (newClaim as any).evidenceFileUrl
        };

        return res.status(201).json({
            success: true,
            message: 'Claim submitted successfully',
            claim: formattedClaim,
        });
    } catch (error: any) {
        if (savedDiskPaths.length > 0) {
            await deleteStoredFiles(savedDiskPaths);
        }
        if (error?.message === 'UNSUPPORTED_MIME') {
            return res.status(400).json({
                success: false,
                message: 'Unsupported evidence file type. Allowed: JPEG, PNG, WebP, or PDF.',
            });
        }
        if (error?.message === 'INVALID_FILE_SIGNATURE') {
            return res.status(400).json({
                success: false,
                message: 'Evidence file content does not match its declared type.',
            });
        }
        if (error?.code === 1009 || error?.httpCode === 413 || /maxFileSize/i.test(String(error?.message || ''))) {
            return res.status(413).json({
                success: false,
                message: 'Evidence file exceeds the 5MB maximum size limit.',
            });
        }
        console.error('Error submitting claim:', error?.message || error);
        return res.status(500).json({ success: false, message: 'Internal server error submitting claim' });
    } finally {
        await Promise.all(tempFiles.map((fp) => fs.promises.unlink(fp).catch(() => undefined)));
    }
}
