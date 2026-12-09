import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { enforceRateLimit } from '@/lib/registrationSecurity';
import { canManageVehicle, getCallerUserId, isPlatformAdmin } from '@/lib/vehicleAuth';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'GET, POST, OPTIONS')) {
        return;
    }

    const caller = requireAuth(req, res);
    if (!caller) {
        return;
    }
    const callerId = getCallerUserId(caller);

    if (req.method === 'GET') {
        const plate = String(req.query.plateNumber || '').trim().toUpperCase();
        if (!plate) return res.status(400).json({ success: false, message: 'plateNumber is required' });

        const [record, vehicle] = await Promise.all([
            prisma.setting.findUnique({ where: { key: `vehicle_transfer:${plate}` } }),
            prisma.vehicle.findFirst({
                where: { plateNumber: { equals: plate, mode: 'insensitive' } },
                include: {
                    driver_profiles: { select: { userId: true } },
                    fleetManager: { select: { userId: true } },
                },
            }),
        ]);

        const parsed = record
            ? typeof record.value === 'string'
                ? JSON.parse(record.value)
                : record.value
            : null;

        const isRequester = Boolean(parsed?.requesterUserId && parsed.requesterUserId === callerId);
        if (!isPlatformAdmin(caller) && !isRequester && !canManageVehicle(vehicle, caller)) {
            return res.status(403).json({
                success: false,
                message: 'Forbidden: only the vehicle owner, requester, or administrator can view this transfer request.',
            });
        }

        return res.status(200).json({ success: true, request: parsed });
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ success: false, message: 'Method not allowed' });
    }

    if (!enforceRateLimit(req, res, 'vehicle-transfer-request', 10, 15 * 60 * 1000)) {
        return;
    }

    const { plateNumber, requesterName, requesterPhone, reason } = req.body ?? {};
    const cleanPlate = String(plateNumber || '').trim().toUpperCase();

    if (!cleanPlate || !requesterName || !requesterPhone) {
        return res.status(400).json({
            success: false,
            message: 'Plate number, your name, and phone number are required.',
        });
    }

    try {
        const vehicle = await prisma.vehicle.findFirst({
            where: { plateNumber: { equals: cleanPlate, mode: 'insensitive' } },
        });

        if (!vehicle) {
            return res.status(404).json({
                success: false,
                message: 'Vehicle not found. You can register it directly.',
            });
        }

        const payload = {
            plateNumber: vehicle.plateNumber,
            vehicleId: vehicle.id,
            requesterUserId: callerId,
            requesterName: String(requesterName).trim(),
            requesterPhone: String(requesterPhone).trim(),
            reason: String(reason || 'Ownership / driver transfer request').trim(),
            status: 'PENDING_OWNER_RELEASE',
            requestedAt: new Date().toISOString(),
        };

        await prisma.setting.upsert({
            where: { key: `vehicle_transfer:${vehicle.plateNumber}` },
            update: { value: JSON.stringify(payload) },
            create: { key: `vehicle_transfer:${vehicle.plateNumber}`, value: JSON.stringify(payload) },
        });

        return res.status(201).json({
            success: true,
            message: `Transfer request submitted for ${vehicle.plateNumber}. The current owner has been notified to release the vehicle.`,
            transferRequest: payload,
        });
    } catch (error: any) {
        console.error('Vehicle transfer request error:', error?.message || error);
        return res.status(500).json({ success: false, message: 'Failed to submit transfer request.' });
    }
}
