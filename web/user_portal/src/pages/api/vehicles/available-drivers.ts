import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { getCallerFleetProfiles, getCallerUserId, isPlatformAdmin } from '@/lib/vehicleAuth';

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

    const callerRole = String(caller.role || '').toUpperCase();
    const admin = isPlatformAdmin(caller);
    const profiles = admin ? { driverProfileId: null, fleetManagerId: null } : await getCallerFleetProfiles(getCallerUserId(caller));

    const allowedRoles = new Set(['ADMIN', 'SUPER_ADMIN', 'DISPATCHER', 'FLEET_MANAGER', 'VEHICLE_OWNER', 'DRIVER']);
    if (!admin && !profiles.fleetManagerId && !profiles.driverProfileId && !allowedRoles.has(callerRole)) {
        return res.status(403).json({
            success: false,
            message: 'Forbidden: Fleet Manager, Vehicle Owner, or Administrator privileges required.',
        });
    }

    try {
        const drivers = await prisma.driverProfile.findMany({
            include: {
                user: {
                    select: {
                        id: true,
                        fullName: true,
                        phone: true,
                    },
                },
            },
            take: 50,
        });

        const formattedDrivers = drivers.map((d) => ({
            driverProfileId: d.id,
            userId: d.userId,
            fullName: d.user?.fullName || 'Unnamed Driver',
            phone: d.user?.phone || 'N/A',
            licenseNumber: d.licenseNumber,
            isOnline: d.isOnline,
            rating: d.averageRating || 5.0,
        }));

        return res.status(200).json({ success: true, drivers: formattedDrivers });
    } catch (error: any) {
        console.error('Error fetching available drivers:', error?.message || error);
        return res.status(500).json({ success: false, message: 'Internal server error fetching drivers' });
    }
}
