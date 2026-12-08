import type { NextApiRequest, NextApiResponse } from 'next';
import { prisma } from '@/lib/prisma';
import { initiateStkPush } from '@/lib/mpesa';
import { applyCorsHeaders, requireAuth } from '@/lib/serverAuth';

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
    if (applyCorsHeaders(req, res, 'GET, POST, PATCH, OPTIONS')) {
        return;
    }

    const caller = requireAuth(req, res);
    if (!caller) return;

    const rideId = String(req.query.id || '');
    const action = String(req.query.action || '');

    if (!rideId || !action) {
        return res.status(400).json({ message: 'Missing ride id or action' });
    }

    const callerId = String(caller.sub || caller.id);
    const callerRole = String(caller.role || '').toUpperCase();
    const isPrivileged = ['ADMIN', 'SUPER_ADMIN', 'DISPATCHER'].includes(callerRole);

    try {
        const existingRide = await prisma.ride.findUnique({
            where: { id: rideId },
            include: {
                passenger: { select: { id: true, phone: true } },
                driver: { select: { id: true, userId: true } },
            },
        });

        if (!existingRide) {
            return res.status(404).json({ message: 'Ride not found' });
        }

        const isAssignedDriver = existingRide.driver?.userId === callerId;
        const isPassenger = existingRide.passengerId === callerId;

        if (action === 'accept') {
            if (!isPrivileged && callerRole !== 'DRIVER') {
                return res.status(403).json({ message: 'Only drivers or dispatchers can accept rides.' });
            }
            const targetDriverLookup = isPrivileged && req.body?.driverId ? String(req.body.driverId) : callerId;
            const profile = await prisma.driverProfile.findFirst({
                where: { OR: [{ id: targetDriverLookup }, { userId: targetDriverLookup }] },
            });
            if (!profile) {
                return res.status(404).json({ message: 'Driver profile not found.' });
            }
            const updated = await prisma.ride.update({
                where: { id: rideId },
                data: {
                    status: 'DRIVER_ASSIGNED',
                    driverId: profile.id,
                },
            });
            return res.status(200).json(updated);
        }

        if (action === 'arrive-at-stop' || action === 'start') {
            if (!isPrivileged && !isAssignedDriver) {
                return res.status(403).json({ message: 'Only the assigned driver can update arrival or start the trip.' });
            }
            const updated = await prisma.ride.update({
                where: { id: rideId },
                data: { status: action === 'start' ? 'IN_PROGRESS' : 'DRIVER_ARRIVED' },
            });
            return res.status(200).json(updated);
        }

        if (action === 'complete') {
            if (!isPrivileged && !isAssignedDriver) {
                return res.status(403).json({ message: 'Only the assigned driver or dispatcher can complete this trip.' });
            }
            const { distanceKm, durationMinutes } = req.body ?? {};
            const boundedDist = Math.min(Math.max(Number(distanceKm || 5), 0.1), 500);
            const boundedMins = Math.min(Math.max(Number(durationMinutes || 12), 1), 600);
            const computedFare =
                existingRide.fare && Number(existingRide.fare) > 0
                    ? Number(existingRide.fare)
                    : Math.max(150, Math.round((150 + boundedDist * 45 + boundedMins * 5) / 50) * 50);

            const updated = await prisma.ride.update({
                where: { id: rideId },
                data: {
                    status: 'COMPLETED',
                    fare: computedFare,
                    ...(distanceKm ? { distance: boundedDist } : {}),
                    ...(durationMinutes ? { duration: Math.round(boundedMins) } : {}),
                },
            });

            let mpesaResult = null;
            const passengerPhone = existingRide.passenger?.phone;
            if (passengerPhone) {
                try {
                    const tripCode = (existingRide as any).tripCode || (existingRide.pickupLocation as any)?.tripCode || rideId.slice(0, 8);
                    mpesaResult = await initiateStkPush({
                        phone: passengerPhone,
                        amount: computedFare,
                        accountReference: tripCode,
                        transactionDesc: `Cabi Trip ${tripCode}`,
                    });
                } catch (mpesaErr: any) {
                    console.warn('Auto M-Pesa STK Push trigger warning:', mpesaErr?.message);
                }
            }

            return res.status(200).json({ fare: computedFare, ride: updated, mpesa: mpesaResult });
        }

        if (action === 'cancel' || action === 'reject' || action === 'pass') {
            if (!isPrivileged && !isAssignedDriver && !isPassenger) {
                return res.status(403).json({ message: 'Only trip participants or dispatchers can cancel this ride.' });
            }
            if (action === 'cancel') {
                const updated = await prisma.ride.update({
                    where: { id: rideId },
                    data: { status: 'CANCELLED' },
                });
                return res.status(200).json(updated);
            }
            return res.status(200).json({ id: rideId, status: 'OK' });
        }

        if (action === 'rate' || action === 'confirm-cash') {
            if (!isPrivileged && !isAssignedDriver && !isPassenger) {
                return res.status(403).json({ message: 'Only trip participants can perform this action.' });
            }
            return res.status(200).json({ id: rideId, success: true });
        }

        return res.status(400).json({ message: `Unsupported ride action: ${action}` });
    } catch (error: any) {
        console.error(`Ride action ${action} failed:`, error?.message);
        return res.status(500).json({ message: 'Failed to process ride action.' });
    }
}
