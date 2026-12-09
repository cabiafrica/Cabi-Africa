import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { canManageVehicle, getCallerFleetProfiles, getCallerUserId, isPlatformAdmin, loadVehicleAccessRecord } from '@/lib/vehicleAuth';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'POST, OPTIONS')) {
        return;
    }

    if (req.method !== 'POST') {
        return res.status(405).json({ success: false, message: 'Method not allowed' });
    }

    const caller = requireAuth(req, res);
    if (!caller) {
        return;
    }

    const { shiftId, vehicleId, driverProfileId } = req.body ?? {};
    const callerId = getCallerUserId(caller);
    const admin = isPlatformAdmin(caller);
    const profiles = await getCallerFleetProfiles(callerId);

    try {
        let activeShift = null;

        if (shiftId && typeof shiftId === 'string') {
            activeShift = await prisma.vehicleShift.findUnique({
                where: { id: shiftId },
                include: { driver: { select: { userId: true } } },
            });
        } else if (vehicleId && typeof vehicleId === 'string') {
            const targetDriverId =
                (admin && typeof driverProfileId === 'string' && driverProfileId) ||
                profiles.driverProfileId ||
                undefined;
            activeShift = await prisma.vehicleShift.findFirst({
                where: {
                    vehicleId,
                    ...(targetDriverId ? { driverProfileId: targetDriverId } : {}),
                    status: 'ACTIVE',
                },
                include: { driver: { select: { userId: true } } },
            });
        }

        if (!activeShift || activeShift.status !== 'ACTIVE') {
            return res.status(404).json({ success: false, message: 'Active shift not found' });
        }

        const isShiftDriver = activeShift.driver?.userId === callerId;
        const vehicleAccess = !admin && !isShiftDriver ? await loadVehicleAccessRecord(activeShift.vehicleId) : null;
        if (!admin && !isShiftDriver && !canManageVehicle(vehicleAccess, caller)) {
            return res.status(403).json({
                success: false,
                message: 'Forbidden: you are not authorized to end this shift.',
            });
        }

        const endedShift = await prisma.vehicleShift.update({
            where: { id: activeShift.id },
            data: {
                status: 'ENDED',
                endedAt: new Date(),
            },
            include: {
                vehicle: true,
                driver: {
                    include: { user: { select: { fullName: true } } },
                },
            },
        });

        return res.status(200).json({
            success: true,
            message: 'Shift ended successfully',
            shift: endedShift,
        });
    } catch (error: any) {
        console.error('Error ending shift:', error?.message || error);
        return res.status(500).json({ success: false, message: 'Internal server error ending shift' });
    }
}
