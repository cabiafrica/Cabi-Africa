import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { canOperateVehicle, getCallerFleetProfiles, getCallerUserId, isPlatformAdmin, loadVehicleAccessRecord } from '@/lib/vehicleAuth';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'GET, OPTIONS')) {
        return;
    }

    if (req.method !== 'GET') {
        return res.status(405).json({ success: false, message: 'Method not allowed' });
    }

    const caller = requireAuth(req, res);
    if (!caller) {
        return;
    }

    const { vehicleId, driverProfileId } = req.query;
    const callerId = getCallerUserId(caller);
    const admin = isPlatformAdmin(caller);
    const profiles = await getCallerFleetProfiles(callerId);

    if (!vehicleId && !driverProfileId && !profiles.driverProfileId) {
        return res.status(400).json({ success: false, message: 'Please provide vehicleId or driverProfileId' });
    }

    try {
        if (!admin) {
            if (typeof vehicleId === 'string' && vehicleId.trim()) {
                const vehicleAccess = await loadVehicleAccessRecord(vehicleId.trim());
                if (!vehicleAccess || !canOperateVehicle(vehicleAccess, caller)) {
                    return res.status(403).json({
                        success: false,
                        message: 'Forbidden: you are not authorized to inspect this vehicle shift.',
                    });
                }
            }
            if (
                typeof driverProfileId === 'string' &&
                driverProfileId.trim() &&
                driverProfileId.trim() !== profiles.driverProfileId &&
                driverProfileId.trim() !== callerId
            ) {
                return res.status(403).json({
                    success: false,
                    message: 'Forbidden: you can only inspect your own active shift.',
                });
            }
        }

        const whereClause: any = { status: 'ACTIVE' };
        if (typeof vehicleId === 'string' && vehicleId.trim()) {
            whereClause.vehicleId = vehicleId.trim();
        }
        if (typeof driverProfileId === 'string' && driverProfileId.trim()) {
            whereClause.driverProfileId =
                !admin && profiles.driverProfileId ? profiles.driverProfileId : driverProfileId.trim();
        } else if (!vehicleId && profiles.driverProfileId) {
            whereClause.driverProfileId = profiles.driverProfileId;
        }

        const currentShift = await prisma.vehicleShift.findFirst({
            where: whereClause,
            include: {
                vehicle: {
                    select: { id: true, plateNumber: true, make: true, model: true, color: true },
                },
                driver: {
                    include: {
                        user: { select: { fullName: true } },
                    },
                },
            },
        });

        if (!currentShift) {
            return res.status(200).json({ success: true, active: false, shift: null });
        }

        return res.status(200).json({ success: true, active: true, shift: currentShift });
    } catch (error: any) {
        console.error('Error fetching current shift:', error?.message || error);
        return res.status(500).json({ success: false, message: 'Internal server error' });
    }
}
