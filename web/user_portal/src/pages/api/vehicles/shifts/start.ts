import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';
import { canManageVehicle, canOperateVehicle, getCallerFleetProfiles, getCallerUserId, isPlatformAdmin, loadVehicleAccessRecord } from '@/lib/vehicleAuth';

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

    const { vehicleId, driverProfileId: requestedDriverProfileId } = req.body ?? {};
    if (!vehicleId || typeof vehicleId !== 'string') {
        return res.status(400).json({ success: false, message: 'Vehicle ID is required' });
    }

    try {
        const vehicleAccess = await loadVehicleAccessRecord(vehicleId);
        if (!vehicleAccess) {
            return res.status(404).json({ success: false, message: 'Vehicle not found' });
        }

        const callerId = getCallerUserId(caller);
        const admin = isPlatformAdmin(caller);
        const manager = canManageVehicle(vehicleAccess, caller);
        const profiles = await getCallerFleetProfiles(callerId);

        let targetDriverProfileId: string | null = null;
        if (admin || manager) {
            targetDriverProfileId =
                typeof requestedDriverProfileId === 'string' && requestedDriverProfileId.trim()
                    ? requestedDriverProfileId.trim()
                    : profiles.driverProfileId;
        } else {
            if (!canOperateVehicle(vehicleAccess, caller) || !profiles.driverProfileId) {
                return res.status(403).json({
                    success: false,
                    message: 'Forbidden: you are not an authorized operator of this vehicle.',
                });
            }
            if (requestedDriverProfileId && requestedDriverProfileId !== profiles.driverProfileId && requestedDriverProfileId !== callerId) {
                return res.status(403).json({
                    success: false,
                    message: 'Forbidden: you can only start a shift for your own driver profile.',
                });
            }
            targetDriverProfileId = profiles.driverProfileId;
        }

        if (!targetDriverProfileId) {
            return res.status(400).json({ success: false, message: 'A valid Driver Profile ID is required.' });
        }

        // Verify the target driver is authorized on this vehicle (primary owner or active VehicleDriver)
        const targetIsPrimary = vehicleAccess.driver_profiles?.id === targetDriverProfileId;
        const targetIsAssigned = (vehicleAccess.vehicleDrivers || []).some(
            (vd) => vd.driver?.id === targetDriverProfileId
        );
        if (!admin && !targetIsPrimary && !targetIsAssigned) {
            return res.status(403).json({
                success: false,
                message: 'Driver is not actively assigned to operate this vehicle.',
            });
        }

        // Atomic mutual-exclusivity check + shift creation inside a single transaction
        const result = await prisma.$transaction(async (tx) => {
            const activeDriverShift = await tx.vehicleShift.findFirst({
                where: { driverProfileId: targetDriverProfileId!, status: 'ACTIVE' },
                include: {
                    vehicle: { select: { plateNumber: true, make: true, model: true } },
                },
            });
            if (activeDriverShift) {
                return {
                    conflict: true as const,
                    code: 'DRIVER_ALREADY_ACTIVE',
                    message: `You are already on an active shift with vehicle ${activeDriverShift.vehicle.plateNumber} (${activeDriverShift.vehicle.make} ${activeDriverShift.vehicle.model}). Please end your current shift before starting a new one.`,
                    currentShift: activeDriverShift,
                };
            }

            const activeVehicleShift = await tx.vehicleShift.findFirst({
                where: { vehicleId, status: 'ACTIVE' },
                include: {
                    driver: { include: { user: { select: { fullName: true } } } },
                },
            });
            if (activeVehicleShift) {
                const driverName = activeVehicleShift.driver.user?.fullName || 'Another driver';
                return {
                    conflict: true as const,
                    code: 'VEHICLE_IN_USE',
                    message: `This vehicle is currently in an active shift operated by ${driverName}. Only one driver can operate a vehicle at a time.`,
                    currentShift: activeVehicleShift,
                };
            }

            const newShift = await tx.vehicleShift.create({
                data: {
                    vehicleId,
                    driverProfileId: targetDriverProfileId!,
                    status: 'ACTIVE',
                    startedAt: new Date(),
                },
                include: {
                    vehicle: true,
                    driver: { include: { user: { select: { fullName: true } } } },
                },
            });
            return { conflict: false as const, shift: newShift };
        });

        if (result.conflict) {
            return res.status(409).json({
                success: false,
                code: result.code,
                message: result.message,
                currentShift: result.currentShift,
            });
        }

        return res.status(201).json({
            success: true,
            message: 'Shift started successfully',
            shift: result.shift,
        });
    } catch (error: any) {
        console.error('Error starting shift:', error?.message || error);
        return res.status(500).json({ success: false, message: 'Internal server error starting shift' });
    }
}
