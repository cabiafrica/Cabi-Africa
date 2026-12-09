import { prisma } from '@/lib/prisma';
import type { AuthenticatedCaller } from '@/lib/serverAuth';

export function isPlatformAdmin(caller: AuthenticatedCaller): boolean {
    const role = String(caller.role || '').toUpperCase();
    return role === 'ADMIN' || role === 'SUPER_ADMIN' || role === 'DISPATCHER';
}

export function getCallerUserId(caller: AuthenticatedCaller): string {
    return String(caller.sub || caller.id || '').trim();
}

export async function getCallerFleetProfiles(userId: string): Promise<{
    driverProfileId: string | null;
    fleetManagerId: string | null;
}> {
    if (!userId) return { driverProfileId: null, fleetManagerId: null };
    const [driverProfile, fleetManager] = await Promise.all([
        prisma.driverProfile.findUnique({ where: { userId }, select: { id: true } }).catch(() => null),
        prisma.fleetManager.findUnique({ where: { userId }, select: { id: true } }).catch(() => null),
    ]);
    return {
        driverProfileId: driverProfile?.id ?? null,
        fleetManagerId: fleetManager?.id ?? null,
    };
}

export async function loadVehicleAccessRecord(vehicleId: string) {
    return prisma.vehicle.findUnique({
        where: { id: vehicleId },
        include: {
            driver_profiles: { select: { id: true, userId: true } },
            fleetManager: { select: { id: true, userId: true } },
            vehicleDrivers: {
                where: { isActive: true },
                include: { driver: { select: { id: true, userId: true } } },
            },
        },
    });
}

export function canManageVehicle(
    vehicle: {
        driver_profiles?: { userId: string } | null;
        fleetManager?: { userId: string } | null;
    } | null,
    caller: AuthenticatedCaller
): boolean {
    if (!vehicle) return false;
    if (isPlatformAdmin(caller)) return true;
    const callerId = getCallerUserId(caller);
    return (
        vehicle.fleetManager?.userId === callerId ||
        vehicle.driver_profiles?.userId === callerId
    );
}

export function canOperateVehicle(
    vehicle: {
        driver_profiles?: { userId: string } | null;
        fleetManager?: { userId: string } | null;
        vehicleDrivers?: Array<{ driver?: { userId: string } | null }>;
    } | null,
    caller: AuthenticatedCaller
): boolean {
    if (!vehicle) return false;
    if (canManageVehicle(vehicle, caller)) return true;
    const callerId = getCallerUserId(caller);
    return (vehicle.vehicleDrivers || []).some((vd) => vd.driver?.userId === callerId);
}
