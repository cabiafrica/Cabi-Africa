import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { enforceRateLimit, isSafeDocumentUrl } from '@/lib/registrationSecurity';

interface CompleteApplicationRequest {
    userId?: string;
    email?: string;
    phone?: string;
    // Step 2 Documents
    nationalIdUrl?: string;
    drivingLicenseUrl?: string;
    psvBadgeUrl?: string;
    passportPhotoUrl?: string;
    aiVerified?: boolean;
    aiScore?: number;
    // Step 3 Vehicle
    vehicleType?: string;
    vehicleMake?: string;
    vehicleModel?: string;
    vehicleYear?: number | string;
    licensePlate?: string;
    allowCoDriver?: boolean;
    vehiclePhotos?: string;
    logbookUrl?: string;
    insuranceUrl?: string;
    inspectionUrl?: string;
}

const PLATE_REGEX = /^[A-Z0-9\s-]{4,16}$/;

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ success: false, message: 'Method not allowed' });
    }

    if (!enforceRateLimit(req, res, 'driver-complete-app', 15, 15 * 60 * 1000)) {
        return;
    }

    // Require signed JWT (either logged-in session or Step-1 onboardingToken)
    const caller = requireAuth(req, res);
    if (!caller) {
        return;
    }

    const data: CompleteApplicationRequest = req.body ?? {};
    const callerRole = (caller.role || '').toUpperCase();
    const isAdmin = callerRole === 'ADMIN' || callerRole === 'SUPER_ADMIN';

    // Prevent IDOR: non-admin callers can only complete their own onboarding application
    if (!isAdmin && data.userId && data.userId !== caller.sub && data.userId !== caller.id) {
        return res.status(403).json({
            success: false,
            message: 'Forbidden: you may only submit onboarding documents for your own account.',
        });
    }

    const targetUserId = isAdmin && data.userId ? data.userId : caller.sub || caller.id;
    if (!targetUserId) {
        return res.status(400).json({ success: false, message: 'Authenticated user identity is required.' });
    }

    // Validate all supplied document and vehicle URLs to block javascript:/data:/SSRF payloads
    const urlFields: Array<[string, string | undefined]> = [
        ['nationalIdUrl', data.nationalIdUrl],
        ['drivingLicenseUrl', data.drivingLicenseUrl],
        ['psvBadgeUrl', data.psvBadgeUrl],
        ['passportPhotoUrl', data.passportPhotoUrl],
        ['vehiclePhotos', data.vehiclePhotos],
        ['logbookUrl', data.logbookUrl],
        ['insuranceUrl', data.insuranceUrl],
        ['inspectionUrl', data.inspectionUrl],
    ];
    for (const [fieldName, urlValue] of urlFields) {
        if (urlValue && !isSafeDocumentUrl(urlValue)) {
            return res.status(400).json({
                success: false,
                message: `Invalid URL provided for ${fieldName}.`,
            });
        }
    }

    const rawPlate = (data.licensePlate || '').trim().toUpperCase();
    if (rawPlate && !PLATE_REGEX.test(rawPlate)) {
        return res.status(400).json({
            success: false,
            message: 'Invalid vehicle license plate format.',
        });
    }

    const currentYear = new Date().getFullYear();
    const parsedYear = data.vehicleYear !== undefined ? Number(data.vehicleYear) : 2020;
    if (!Number.isInteger(parsedYear) || parsedYear < 1990 || parsedYear > currentYear + 1) {
        return res.status(400).json({
            success: false,
            message: `Vehicle year must be between 1990 and ${currentYear + 1}.`,
        });
    }

    try {
        // 1. Locate user strictly by verified targetUserId
        const user = await prisma.user.findUnique({
            where: { id: targetUserId },
            include: {
                driverProfile: true,
            },
        });

        if (!user) {
            return res.status(404).json({ success: false, message: 'Driver user profile not found. Please complete Step 1 first.' });
        }

        // Prevent non-driver accounts (e.g., ADMIN/SUPER_ADMIN) from being converted/downgraded
        const userRole = String((user as any).role || '').toUpperCase();
        if (userRole === 'ADMIN' || userRole === 'SUPER_ADMIN') {
            return res.status(403).json({
                success: false,
                message: 'Administrative accounts cannot be modified via driver onboarding.',
            });
        }

        // 2. Locate or create DriverProfile
        let driverProfile = user.driverProfile;
        if (!driverProfile) {
            driverProfile = await prisma.driverProfile.create({
                data: {
                    userId: user.id,
                    licenseNumber: `DL-${Date.now().toString().slice(-6)}`,
                },
            });
        }

        // 3. Create or update Vehicle ONLY if unowned or owned by this driverProfile (block vehicle hijacking)
        let vehicleRecord = null;
        if (rawPlate) {
            const existingVehicle = await prisma.vehicle.findUnique({
                where: { plateNumber: rawPlate },
            });

            if (existingVehicle && existingVehicle.driverProfileId !== driverProfile.id) {
                return res.status(409).json({
                    success: false,
                    message: 'This vehicle registration plate is already linked to another driver profile.',
                });
            }

            const vehicleTypeMap: Record<string, 'STANDARD' | 'PREMIUM' | 'XL' | 'BODA'> = {
                boda: 'BODA',
                motorcycle: 'BODA',
                tuktuk: 'BODA',
                car: 'STANDARD',
                standard: 'STANDARD',
                comfort: 'PREMIUM',
                premium: 'PREMIUM',
                executive: 'PREMIUM',
                psv: 'XL',
                xl: 'XL',
            };
            const mappedType = vehicleTypeMap[(data.vehicleType || 'standard').toLowerCase()] || 'STANDARD';

            if (existingVehicle) {
                vehicleRecord = await prisma.vehicle.update({
                    where: { plateNumber: rawPlate },
                    data: {
                        make: (data.vehicleMake || existingVehicle.make || 'Toyota').slice(0, 64),
                        model: (data.vehicleModel || existingVehicle.model || 'Fielder').slice(0, 64),
                        year: parsedYear,
                        type: mappedType as any,
                        frontPhotoUrl: data.vehiclePhotos || existingVehicle.frontPhotoUrl || null,
                        logbookImageUrl: data.logbookUrl || null,
                        insuranceCertificateUrl: data.insuranceUrl || null,
                        inspectionReportUrl: data.inspectionUrl || null,
                    },
                });
            } else {
                vehicleRecord = await prisma.vehicle.create({
                    data: {
                        plateNumber: rawPlate,
                        driverProfileId: driverProfile.id,
                        make: (data.vehicleMake || 'Toyota').slice(0, 64),
                        model: (data.vehicleModel || 'Fielder').slice(0, 64),
                        year: parsedYear,
                        type: mappedType as any,
                        frontPhotoUrl: data.vehiclePhotos || null,
                        logbookImageUrl: data.logbookUrl || null,
                        insuranceCertificateUrl: data.insuranceUrl || null,
                        inspectionReportUrl: data.inspectionUrl || null,
                    },
                });
            }
        }

        // 4. Persist real Prisma Document rows so Admin Driver Approval sees uploaded files
        const docEntries: Array<{ type: string; url?: string | null }> = [
            { type: 'ID_FRONT', url: data.nationalIdUrl },
            { type: 'LICENSE_FRONT', url: data.drivingLicenseUrl },
            { type: 'PSV_BADGE', url: data.psvBadgeUrl },
            { type: 'PROFILE_PHOTO', url: data.passportPhotoUrl },
            { type: 'VEHICLE_LOGBOOK', url: data.logbookUrl },
            { type: 'VEHICLE_INSURANCE', url: data.insuranceUrl },
            { type: 'VEHICLE_INSPECTION', url: data.inspectionUrl },
        ].filter((entry) => typeof entry.url === 'string' && entry.url.trim().length > 0);

        if (docEntries.length > 0 && (prisma as any)?.document?.create) {
            for (const entry of docEntries) {
                const existingDoc = await (prisma.document as any)
                    .findFirst?.({
                        where: { driverProfileId: driverProfile.id, type: entry.type },
                        select: { id: true },
                    })
                    .catch(() => null);
                if (existingDoc) {
                    await (prisma.document as any)
                        .update({
                            where: { id: existingDoc.id },
                            data: { url: String(entry.url).trim(), status: 'PENDING', rejectionReason: null },
                        })
                        .catch(() => null);
                } else {
                    await (prisma.document as any)
                        .create({
                            data: {
                                driverProfileId: driverProfile.id,
                                type: entry.type,
                                url: String(entry.url).trim(),
                                status: 'PENDING',
                            },
                        })
                        .catch(() => null);
                }
            }
        }

        // 5. Persist document package in settings store for compliance audit
        const referenceNumber = `CABI-DRV-${Date.now().toString().slice(-6)}`;
        const documentPackage = {
            referenceNumber,
            userId: user.id,
            driverProfileId: driverProfile.id,
            email: user.email,
            phone: user.phone,
            nationalIdUrl: data.nationalIdUrl,
            drivingLicenseUrl: data.drivingLicenseUrl,
            psvBadgeUrl: data.psvBadgeUrl,
            passportPhotoUrl: data.passportPhotoUrl,
            vehiclePhotos: data.vehiclePhotos,
            logbookUrl: data.logbookUrl,
            insuranceUrl: data.insuranceUrl,
            inspectionUrl: data.inspectionUrl,
            aiVerified: Boolean(data.aiVerified),
            aiScore: typeof data.aiScore === 'number' ? Math.max(0, Math.min(100, data.aiScore)) : 0,
            vehicle: vehicleRecord
                ? {
                      id: vehicleRecord.id,
                      plateNumber: vehicleRecord.plateNumber,
                      make: vehicleRecord.make,
                      model: vehicleRecord.model,
                      year: vehicleRecord.year,
                  }
                : null,
            submittedAt: new Date().toISOString(),
            status: 'PENDING_COMPLIANCE_REVIEW',
        };

        await prisma.setting.upsert({
            where: { key: `driver_application:${driverProfile.id}` },
            update: { value: JSON.stringify(documentPackage) },
            create: { key: `driver_application:${driverProfile.id}`, value: JSON.stringify(documentPackage) },
        });

        // Update passportPhotoUrl & set status to PENDING for non-active driver accounts (never downgrade active drivers)
        const userUpdates: Record<string, any> = {};
        if (data.passportPhotoUrl) {
            userUpdates.passportPhotoUrl = String(data.passportPhotoUrl).trim();
        }
        if (String((user as any).status || '').toUpperCase() !== 'ACTIVE') {
            userUpdates.status = 'PENDING';
        }
        if (Object.keys(userUpdates).length > 0) {
            await prisma.user.update({
                where: { id: user.id },
                data: userUpdates as any,
            });
        }

        return res.status(200).json({
            success: true,
            referenceNumber,
            driverProfileId: driverProfile.id,
            message: 'Driver application and vehicle details successfully submitted for compliance review.',
        });
    } catch (error: any) {
        console.error('Error completing driver application:', error);
        return res.status(500).json({
            success: false,
            message: 'Failed to complete application. Please try again.',
        });
    }
}
