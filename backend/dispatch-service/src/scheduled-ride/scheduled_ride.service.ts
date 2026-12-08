import {
  Injectable,
  Logger,
  BadRequestException,
  NotFoundException,
  ForbiddenException,
  ConflictException,
  OnModuleInit,
  OnModuleDestroy,
} from '@nestjs/common';
import { PrismaService } from '@cabi/backend/database';
import { MatchingService } from '../matching/matching.service';

export interface CreateScheduledRideInput {
  pickupLocation: { lat: number; lng: number; address?: string };
  dropoffLocation: { lat: number; lng: number; address?: string };
  scheduledAt: string;
  vehicleType?: string;
  flightNumber?: string;
  notes?: string;
}

const MIN_LEAD_MINUTES = 30;
const MAX_LEAD_DAYS = 30;
const DRIVER_CANCEL_CUTOFF_MINUTES = 45;
const PASSENGER_FREE_CANCEL_MINUTES = 60;
const DRIVER_OVERLAP_WINDOW_MINUTES = 45;
const AUTO_DISPATCH_WINDOW_MINUTES = 20;
const REMINDER_WINDOW_MIN_MINUTES = 55;
const REMINDER_WINDOW_MAX_MINUTES = 65;

@Injectable()
export class ScheduledRideService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(ScheduledRideService.name);
  private schedulerInterval: ReturnType<typeof setInterval> | null = null;
  private isProcessing = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly matchingService: MatchingService,
  ) {}

  onModuleInit() {
    if (process.env.NODE_ENV === 'test') return;
    this.logger.log('ScheduledRideService worker active (60s dispatch & reminder cycle).');
    this.schedulerInterval = setInterval(() => {
      void this.processDueScheduledRides();
    }, 60_000);
  }

  onModuleDestroy() {
    if (this.schedulerInterval) {
      clearInterval(this.schedulerInterval);
      this.schedulerInterval = null;
    }
  }

  private normalizeVehicleType(raw?: string): 'STANDARD' | 'PREMIUM' | 'XL' | 'BODA' {
    const v = (raw || 'STANDARD').trim().toUpperCase();
    if (v === 'BODA' || v === 'BIKE' || v === 'BIKES') return 'BODA';
    if (v === 'COMFORT' || v === 'PREMIUM' || v === 'EXECUTIVE' || v === 'VIP') return 'PREMIUM';
    if (v === 'XL' || v === 'SUV' || v === 'VAN') return 'XL';
    return 'STANDARD';
  }

  private haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
    const toRad = (deg: number) => (deg * Math.PI) / 180;
    const R = 6371;
    const dLat = toRad(lat2 - lat1);
    const dLng = toRad(lng2 - lng1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) *
      Math.sin(dLng / 2) * Math.sin(dLng / 2);
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  private estimateLockedFare(distanceKm: number, vehicleType: string): {
    fare: number;
    baseFare: number;
    durationMinutes: number;
  } {
    const safeDistance = Math.max(1.0, distanceKm);
    const durationMinutes = Math.max(8, Math.round((safeDistance / 28) * 60));

    const rates: Record<string, { base: number; perKm: number; perMin: number; min: number }> = {
      BODA: { base: 60, perKm: 28, perMin: 3, min: 100 },
      STANDARD: { base: 150, perKm: 48, perMin: 5, min: 250 },
      PREMIUM: { base: 250, perKm: 68, perMin: 7, min: 450 },
      XL: { base: 300, perKm: 75, perMin: 8, min: 550 },
    };
    const r = rates[vehicleType] || rates.STANDARD;
    const raw = r.base + safeDistance * r.perKm + durationMinutes * r.perMin;
    const fare = Math.round(Math.max(r.min, raw) / 10) * 10;
    return { fare, baseFare: r.base, durationMinutes };
  }

  private formatRideResponse(ride: any) {
    const pickup = (ride.pickupLocation || {}) as Record<string, any>;
    const dropoff = (ride.dropoffLocation || {}) as Record<string, any>;
    const driverUser = ride.driver?.user;
    const activeVehicle = Array.isArray(ride.driver?.vehicles) && ride.driver.vehicles.length > 0
      ? ride.driver.vehicles[0]
      : null;

    const passengerName = ride.passenger?.fullName ||
      `${ride.passenger?.firstName || ''} ${ride.passenger?.lastName || ''}`.trim() ||
      ride.passenger?.email ||
      'Passenger';

    const driverName = driverUser?.fullName ||
      `${driverUser?.firstName || ''} ${driverUser?.lastName || ''}`.trim() ||
      null;

    const vehicleInfo = activeVehicle
      ? `${activeVehicle.make || ''} ${activeVehicle.model || ''} • ${activeVehicle.plateNumber || ''}`.trim()
      : null;

    const uiStatus = ride.status === 'SCHEDULED'
      ? (ride.driverId ? 'CAPTAIN ASSIGNED' : 'AWAITING CAPTAIN')
      : ride.status;

    return {
      id: ride.id,
      tripCode: ride.tripCode,
      passengerId: ride.passengerId,
      passengerName,
      passengerPhone: ride.passenger?.phone || '',
      driverId: ride.driverId || null,
      assignedCaptain: driverName,
      driverPhone: driverUser?.phone || null,
      driverRating: ride.driver?.rating ?? null,
      vehicleInfo,
      vehicleType: ride.requestedVehicleType || 'STANDARD',
      pickupLocation: pickup.address || 'Pickup Location',
      dropoffLocation: dropoff.address || 'Destination',
      pickupCoords: { lat: pickup.lat, lng: pickup.lng },
      dropoffCoords: { lat: dropoff.lat, lng: dropoff.lng },
      scheduledAt: ride.scheduledAt ? new Date(ride.scheduledAt).toISOString() : null,
      pickupTime: ride.scheduledAt ? new Date(ride.scheduledAt).toISOString() : null,
      estimatedFare: Number(ride.fare ?? 0),
      fare: Number(ride.fare ?? 0),
      distanceKm: ride.distance ?? 0,
      durationMinutes: ride.duration ?? 0,
      flightNumber: ride.flightNumber || null,
      notes: ride.scheduledNotes || null,
      status: ride.status,
      displayStatus: uiStatus,
      createdAt: ride.createdAt,
    };
  }

  async createScheduledRide(passengerId: string, input: CreateScheduledRideInput) {
    if (!input?.scheduledAt) {
      throw new BadRequestException('scheduledAt ISO timestamp is required.');
    }
    const scheduledAt = new Date(input.scheduledAt);
    if (Number.isNaN(scheduledAt.getTime())) {
      throw new BadRequestException('Invalid scheduledAt date format.');
    }

    const now = Date.now();
    const minTime = now + MIN_LEAD_MINUTES * 60_000;
    const maxTime = now + MAX_LEAD_DAYS * 24 * 60 * 60_000;

    if (scheduledAt.getTime() < minTime) {
      throw new BadRequestException(
        `Trips must be scheduled at least ${MIN_LEAD_MINUTES} minutes in advance.`,
      );
    }
    if (scheduledAt.getTime() > maxTime) {
      throw new BadRequestException(
        `Trips cannot be scheduled more than ${MAX_LEAD_DAYS} days in advance.`,
      );
    }

    const pLat = Number(input.pickupLocation?.lat);
    const pLng = Number(input.pickupLocation?.lng);
    const dLat = Number(input.dropoffLocation?.lat);
    const dLng = Number(input.dropoffLocation?.lng);

    if (
      !Number.isFinite(pLat) || !Number.isFinite(pLng) ||
      !Number.isFinite(dLat) || !Number.isFinite(dLng)
    ) {
      throw new BadRequestException('Valid pickup and dropoff coordinates are required.');
    }

    const vehicleType = this.normalizeVehicleType(input.vehicleType);
    const distanceKm = Number(this.haversineKm(pLat, pLng, dLat, dLng).toFixed(2));
    const { fare, baseFare, durationMinutes } = this.estimateLockedFare(distanceKm, vehicleType);

    const tripCode = `SCH-${Math.random().toString(36).substring(2, 5).toUpperCase()}-${Math.floor(1000 + Math.random() * 9000)}`;

    const created = await (this.prisma.ride as any).create({
      data: {
        passengerId,
        status: 'SCHEDULED',
        isScheduled: true,
        scheduledAt,
        pickupLocation: {
          lat: pLat,
          lng: pLng,
          address: (input.pickupLocation?.address || 'Current Location').trim(),
        },
        dropoffLocation: {
          lat: dLat,
          lng: dLng,
          address: (input.dropoffLocation?.address || 'Destination').trim(),
        },
        fare,
        baseFare,
        distance: distanceKm,
        duration: durationMinutes,
        requestedVehicleType: vehicleType,
        tripCode,
        flightNumber: input.flightNumber?.trim() || null,
        scheduledNotes: input.notes?.trim() || null,
      },
      include: {
        passenger: { select: { id: true, fullName: true, firstName: true, lastName: true, email: true, phone: true } },
        driver: {
          include: {
            user: { select: { id: true, fullName: true, firstName: true, lastName: true, phone: true } },
            vehicles: { take: 1 },
          },
        },
      },
    });

    this.logger.log(`Created scheduled ride ${created.id} (${tripCode}) for passenger ${passengerId} at ${scheduledAt.toISOString()}`);
    return this.formatRideResponse(created);
  }

  async getPassengerRides(passengerId: string) {
    const rides = await (this.prisma.ride as any).findMany({
      where: {
        passengerId,
        isScheduled: true,
      },
      orderBy: { scheduledAt: 'asc' },
      include: {
        passenger: { select: { id: true, fullName: true, firstName: true, lastName: true, email: true, phone: true } },
        driver: {
          include: {
            user: { select: { id: true, fullName: true, firstName: true, lastName: true, phone: true } },
            vehicles: { take: 1 },
          },
        },
      },
    });
    return rides.map((r: any) => this.formatRideResponse(r));
  }

  private async resolveDriverProfile(driverUserOrProfileId: string) {
    return this.prisma.driverProfile.findFirst({
      where: {
        OR: [{ id: driverUserOrProfileId }, { userId: driverUserOrProfileId }],
      },
      include: { user: true },
    });
  }

  async getAvailableRides() {
    const now = new Date();
    const rides = await (this.prisma.ride as any).findMany({
      where: {
        isScheduled: true,
        status: 'SCHEDULED',
        driverId: null,
        scheduledAt: { gt: now },
      },
      orderBy: { scheduledAt: 'asc' },
      take: 50,
      include: {
        passenger: { select: { id: true, fullName: true, firstName: true, lastName: true, email: true, phone: true } },
      },
    });
    return rides.map((r: any) => this.formatRideResponse(r));
  }

  async getAssignedRides(driverUserOrProfileId: string) {
    const profile = await this.resolveDriverProfile(driverUserOrProfileId);
    if (!profile) return [];

    const rides = await (this.prisma.ride as any).findMany({
      where: {
        isScheduled: true,
        driverId: profile.id,
        status: { in: ['SCHEDULED', 'DRIVER_ASSIGNED', 'DRIVER_ARRIVED', 'IN_PROGRESS'] },
      },
      orderBy: { scheduledAt: 'asc' },
      include: {
        passenger: { select: { id: true, fullName: true, firstName: true, lastName: true, email: true, phone: true } },
        driver: {
          include: {
            user: { select: { id: true, fullName: true, firstName: true, lastName: true, phone: true } },
            vehicles: { take: 1 },
          },
        },
      },
    });
    return rides.map((r: any) => this.formatRideResponse(r));
  }

  async acceptScheduledRide(rideId: string, driverUserOrProfileId: string) {
    const profile = await this.resolveDriverProfile(driverUserOrProfileId);
    if (!profile) {
      throw new ForbiddenException('Active driver profile required to accept scheduled rides.');
    }

    const driverStatus = ((profile as any).status || profile.user?.status || '').toString().toUpperCase();
    if (['PENDING', 'PENDING_APPROVAL', 'SUSPENDED', 'BLOCKED', 'REJECTED'].includes(driverStatus)) {
      throw new ForbiddenException('Your driver account must be verified before accepting scheduled rides.');
    }

    const target = await (this.prisma.ride as any).findUnique({ where: { id: rideId } });
    if (!target || !target.isScheduled) {
      throw new NotFoundException(`Scheduled ride ${rideId} not found.`);
    }
    if (target.status !== 'SCHEDULED' || target.driverId) {
      throw new ConflictException('This scheduled ride has already been claimed or is no longer available.');
    }

    // Prevent driver double-booking within +/- 45 minutes
    if (target.scheduledAt) {
      const targetMs = new Date(target.scheduledAt).getTime();
      const windowStart = new Date(targetMs - DRIVER_OVERLAP_WINDOW_MINUTES * 60_000);
      const windowEnd = new Date(targetMs + DRIVER_OVERLAP_WINDOW_MINUTES * 60_000);

      const conflict = await (this.prisma.ride as any).findFirst({
        where: {
          driverId: profile.id,
          isScheduled: true,
          status: 'SCHEDULED',
          scheduledAt: { gte: windowStart, lte: windowEnd },
        },
      });
      if (conflict) {
        throw new ConflictException(
          `You already have a scheduled trip within ${DRIVER_OVERLAP_WINDOW_MINUTES} minutes of this pickup time.`,
        );
      }
    }

    // Atomic conditional claim prevents concurrent race conditions
    const claimed = await (this.prisma.ride as any).updateMany({
      where: { id: rideId, status: 'SCHEDULED', driverId: null },
      data: { driverId: profile.id },
    });

    if (claimed.count === 0) {
      throw new ConflictException('Another driver just claimed this scheduled ride.');
    }

    const updated = await (this.prisma.ride as any).findUnique({
      where: { id: rideId },
      include: {
        passenger: { select: { id: true, fullName: true, firstName: true, lastName: true, email: true, phone: true } },
        driver: {
          include: {
            user: { select: { id: true, fullName: true, firstName: true, lastName: true, phone: true } },
            vehicles: { take: 1 },
          },
        },
      },
    });

    this.logger.log(`Driver ${profile.id} claimed scheduled ride ${rideId}`);
    return this.formatRideResponse(updated);
  }

  async cancelScheduledRide(rideId: string, passengerId: string, isAdmin = false) {
    const ride = await (this.prisma.ride as any).findUnique({ where: { id: rideId } });
    if (!ride || !ride.isScheduled) {
      throw new NotFoundException(`Scheduled ride ${rideId} not found.`);
    }
    if (!isAdmin && ride.passengerId !== passengerId) {
      throw new ForbiddenException('You are not authorized to cancel this scheduled ride.');
    }
    if (ride.status === 'CANCELLED' || ride.status === 'COMPLETED') {
      throw new BadRequestException(`Cannot cancel a ride with status ${ride.status}.`);
    }

    const minutesUntil = ride.scheduledAt
      ? (new Date(ride.scheduledAt).getTime() - Date.now()) / 60_000
      : 999;

    await this.prisma.ride.update({
      where: { id: rideId },
      data: { status: 'CANCELLED' },
    });

    return {
      cancelled: true,
      id: rideId,
      freeCancellation: minutesUntil >= PASSENGER_FREE_CANCEL_MINUTES,
      message: minutesUntil >= PASSENGER_FREE_CANCEL_MINUTES
        ? 'Scheduled ride cancelled with no fee.'
        : 'Scheduled ride cancelled.',
    };
  }

  async cancelByDriver(rideId: string, driverUserOrProfileId: string) {
    const profile = await this.resolveDriverProfile(driverUserOrProfileId);
    if (!profile) {
      throw new ForbiddenException('Driver profile not found.');
    }

    const ride = await (this.prisma.ride as any).findUnique({ where: { id: rideId } });
    if (!ride || !ride.isScheduled) {
      throw new NotFoundException(`Scheduled ride ${rideId} not found.`);
    }
    if (ride.driverId !== profile.id) {
      throw new ForbiddenException('You are not assigned to this scheduled ride.');
    }
    if (ride.status === 'CANCELLED' || ride.status === 'COMPLETED') {
      throw new BadRequestException('This scheduled ride is already finalized.');
    }

    if (ride.scheduledAt) {
      const minutesUntil = (new Date(ride.scheduledAt).getTime() - Date.now()) / 60_000;
      if (minutesUntil < DRIVER_CANCEL_CUTOFF_MINUTES) {
        throw new ForbiddenException(
          `Drivers cannot release a scheduled ride within ${DRIVER_CANCEL_CUTOFF_MINUTES} minutes of pickup.`,
        );
      }
    }

    // Release ride back to marketplace instead of cancelling passenger's booking
    await (this.prisma.ride as any).update({
      where: { id: rideId },
      data: { driverId: null, status: 'SCHEDULED' },
    });

    this.logger.log(`Driver ${profile.id} released scheduled ride ${rideId} back to marketplace.`);
    return { released: true, id: rideId };
  }

  async getAdminScheduledRides(status?: string) {
    const where: any = { isScheduled: true };
    if (status && status !== 'ALL') {
      if (status === 'PENDING') {
        where.status = 'SCHEDULED';
        where.driverId = null;
      } else if (status === 'ASSIGNED') {
        where.status = { in: ['SCHEDULED', 'DRIVER_ASSIGNED'] };
        where.driverId = { not: null };
      } else {
        where.status = status;
      }
    }

    const rides = await (this.prisma.ride as any).findMany({
      where,
      orderBy: { scheduledAt: 'asc' },
      take: 100,
      include: {
        passenger: { select: { id: true, fullName: true, firstName: true, lastName: true, email: true, phone: true } },
        driver: {
          include: {
            user: { select: { id: true, fullName: true, firstName: true, lastName: true, phone: true } },
            vehicles: { take: 1 },
          },
        },
      },
    });
    return rides.map((r: any) => this.formatRideResponse(r));
  }

  async processDueScheduledRides(): Promise<void> {
    if (this.isProcessing) return;
    this.isProcessing = true;
    try {
      const now = new Date();

      // 1. Mark 60-minute reminders
      const remindStart = new Date(now.getTime() + REMINDER_WINDOW_MIN_MINUTES * 60_000);
      const remindEnd = new Date(now.getTime() + REMINDER_WINDOW_MAX_MINUTES * 60_000);
      const dueReminders = await (this.prisma.ride as any).findMany({
        where: {
          isScheduled: true,
          status: 'SCHEDULED',
          scheduledReminderSentAt: null,
          scheduledAt: { gte: remindStart, lte: remindEnd },
        },
        select: { id: true, passengerId: true, driverId: true, scheduledAt: true },
      });

      for (const r of dueReminders) {
        await (this.prisma.ride as any).update({
          where: { id: r.id },
          data: { scheduledReminderSentAt: now },
        });
        this.logger.log(`Scheduled 60m reminder marked for ride ${r.id} (pickup ${r.scheduledAt}).`);
      }

      // 2. Promote rides within 20-minute auto-dispatch window
      const dispatchHorizon = new Date(now.getTime() + AUTO_DISPATCH_WINDOW_MINUTES * 60_000);
      const expiredCutoff = new Date(now.getTime() - 30 * 60_000);

      const dueRides = await (this.prisma.ride as any).findMany({
        where: {
          isScheduled: true,
          status: 'SCHEDULED',
          scheduledAt: { lte: dispatchHorizon, gt: expiredCutoff },
        },
        include: { driver: true },
      });

      for (const ride of dueRides) {
        if (ride.driverId && ride.driver?.isOnline) {
          await this.prisma.ride.update({
            where: { id: ride.id },
            data: { status: 'DRIVER_ASSIGNED' },
          });
          this.logger.log(`Promoted claimed scheduled ride ${ride.id} -> DRIVER_ASSIGNED (driver ${ride.driverId} online).`);
          continue;
        }

        // Unclaimed or claimed driver is offline -> dispatch to nearest online driver
        const pickup = (ride.pickupLocation || {}) as Record<string, any>;
        let matchedDriverId: string | null = null;
        if (typeof pickup.lat === 'number' && typeof pickup.lng === 'number') {
          try {
            const nearby = await this.matchingService.findNearbyDrivers({
              pickupLat: pickup.lat,
              pickupLng: pickup.lng,
              maxDistanceKm: 12,
              vehicleType: ride.requestedVehicleType || undefined,
            });
            if (Array.isArray(nearby) && nearby.length > 0) {
              matchedDriverId = nearby[0].driverId || null;
            }
          } catch (matchErr: any) {
            this.logger.warn(`Scheduled ride ${ride.id} auto-match skipped: ${matchErr?.message}`);
          }
        }

        await (this.prisma.ride as any).update({
          where: { id: ride.id },
          data: {
            driverId: matchedDriverId,
            status: matchedDriverId ? 'DRIVER_ASSIGNED' : 'REQUESTED',
            dispatchAttempts: (ride.dispatchAttempts || 0) + 1,
            matchingStartedAt: now,
          },
        });
        this.logger.log(
          `Dispatched due scheduled ride ${ride.id} -> ${matchedDriverId ? `DRIVER_ASSIGNED (${matchedDriverId})` : 'REQUESTED'}.`,
        );
      }

      // 3. Auto-cancel stale missed scheduled rides (>30 min past pickup without activation)
      await (this.prisma.ride as any).updateMany({
        where: {
          isScheduled: true,
          status: 'SCHEDULED',
          scheduledAt: { lte: expiredCutoff },
        },
        data: { status: 'CANCELLED' },
      });
    } catch (err: any) {
      this.logger.error(`Error in ScheduledRideService cycle: ${err?.message || err}`);
    } finally {
      this.isProcessing = false;
    }
  }
}
