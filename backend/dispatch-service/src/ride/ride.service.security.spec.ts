import { BadRequestException, ConflictException, ForbiddenException } from '@nestjs/common';
import { RideService } from './ride.service';
import { ScheduledRideService } from '../scheduled-ride/scheduled_ride.service';
import { EarningsController } from '../../../../libs/backend/payment-service/src/lib/payment.controller';

describe('Phase 1 Security & State-Machine Hardening', () => {
  let rideService: RideService;
  let mockPrisma: any;
  let mockSettings: any;
  let mockCommission: any;
  let mockPricing: any;

  beforeEach(() => {
    mockPrisma = {
      ride: {
        findUnique: jest.fn(),
        findFirst: jest.fn(),
        findMany: jest.fn(),
        create: jest.fn(),
        update: jest.fn(),
        updateMany: jest.fn(),
      },
      driverProfile: {
        findFirst: jest.fn().mockResolvedValue(null),
        findUnique: jest.fn(),
      },
      user: {
        findUnique: jest.fn().mockResolvedValue({
          isVerifiedPassenger: true,
          isIdentityVerified: true,
          passengerTripCount: 0,
          maxFreeTrips: 1,
        }),
      },
      transactionLedger: {
        findFirst: jest.fn().mockResolvedValue(null),
      },
      occurrence: {
        create: jest.fn(),
      },
    };
    mockSettings = {
      getSystemSetting: jest.fn().mockResolvedValue(null),
      updateSystemSetting: jest.fn().mockResolvedValue(undefined),
    };
    mockCommission = {
      calculateTripPayout: jest.fn().mockResolvedValue({
        platformCommission: 180,
        driverNetTakeHome: 810,
      }),
    };
    mockPricing = {
      calculateFare: jest.fn().mockResolvedValue({
        finalFare: 450,
        surgedPreRoundFare: 448,
        roundingStep: 50,
      }),
    };
    const mockMatching: any = { matchRideToDriver: jest.fn().mockResolvedValue(null) };
    const mockBadge: any = { checkAndAwardBadges: jest.fn().mockResolvedValue([]), creditRidePoints: jest.fn() };
    const mockNotif: any = { sendNotification: jest.fn(), sendPassengerReceipt: jest.fn(), sendDriverReceipt: jest.fn() };

    rideService = new RideService(
      mockPrisma,
      mockMatching,
      mockBadge,
      mockCommission,
      mockSettings,
      mockNotif,
      mockPricing,
    );
  });

  it('blocks unauthorized third-party caller (IDOR) across all ride mutation methods', async () => {
    const ride = {
      id: 'ride-1',
      passengerId: 'pax-owner',
      driverId: 'drv-profile-1',
      status: 'IN_PROGRESS',
      fare: 500,
      pickupLocation: { lat: -1.28, lng: 36.82 },
      dropoffLocation: { lat: -1.26, lng: 36.80 },
    };
    mockPrisma.ride.findUnique.mockResolvedValue(ride);
    const attacker = { id: 'attacker-user', role: 'PASSENGER' };

    await expect(rideService.arriveDriver('ride-1', undefined, attacker)).rejects.toThrow(ForbiddenException);
    await expect(rideService.startRide('ride-1', undefined, attacker)).rejects.toThrow(ForbiddenException);
    await expect(rideService.completeRide('ride-1', undefined, attacker)).rejects.toThrow(ForbiddenException);
    await expect(rideService.confirmCashPayment('ride-1', 500, attacker)).rejects.toThrow(ForbiddenException);
    await expect(rideService.cancelRide('ride-1', 'hijack', attacker)).rejects.toThrow(ForbiddenException);
    await expect(rideService.addStop('ride-1', 'Westlands', undefined, attacker)).rejects.toThrow(ForbiddenException);
    await expect(rideService.arriveAtStop('ride-1', 0, attacker)).rejects.toThrow(ForbiddenException);
    await expect(rideService.respondToChange('ride-1', 'accepted', attacker)).rejects.toThrow(ForbiddenException);
  });

  it('prevents infinite wait-fee wallet inflation when cancelRide is called on an already-cancelled ride', async () => {
    mockPrisma.ride.findUnique.mockResolvedValue({
      id: 'ride-cancelled',
      passengerId: 'pax-1',
      driverId: 'drv-1',
      status: 'CANCELLED',
      driverArrivedAt: new Date(Date.now() - 20 * 60_000),
    });
    mockPrisma.ride.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      rideService.cancelRide('ride-cancelled', 'retry', { id: 'pax-1', role: 'PASSENGER' }),
    ).rejects.toThrow(ConflictException);
    expect(mockSettings.updateSystemSetting).not.toHaveBeenCalled();
  });

  it('prevents double-settlement race in completeRide when concurrent updateMany loses lock', async () => {
    mockPrisma.ride.findUnique.mockResolvedValue({
      id: 'ride-race',
      passengerId: 'pax-1',
      driverId: 'drv-profile-1',
      status: 'IN_PROGRESS',
      fare: 500,
      pickupLocation: { lat: -1.28, lng: 36.82 },
      dropoffLocation: { lat: -1.26, lng: 36.80 },
      updatedAt: new Date(Date.now() - 10 * 60_000),
    });
    mockPrisma.ride.updateMany.mockResolvedValue({ count: 0 });

    await expect(
      rideService.completeRide('ride-race', { distanceKm: 5, durationMinutes: 10 }, { id: 'u-drv', driverProfileId: 'drv-profile-1', role: 'DRIVER' }),
    ).rejects.toThrow(ConflictException);
    expect(mockCommission.calculateTripPayout).not.toHaveBeenCalled();
  });

  it('blocks driver hijack race in acceptRide when ride is already claimed by another driver', async () => {
    mockPrisma.ride.findUnique.mockResolvedValue({
      id: 'ride-accept',
      status: 'DRIVER_ASSIGNED',
      driverId: 'drv-other',
      requestedVehicleType: 'STANDARD',
    });
    mockPrisma.driverProfile.findFirst.mockResolvedValue({
      id: 'drv-late',
      vehicles: [{ type: 'STANDARD' }],
    });
    mockPrisma.ride.updateMany.mockResolvedValue({ count: 0 });

    await expect(rideService.acceptRide('ride-accept', 'drv-late')).rejects.toThrow(ConflictException);
  });

  it('rejects confirmCashPayment on non-active status and mismatched/zero amounts', async () => {
    const driverCaller = { id: 'u-drv', driverProfileId: 'drv-1', role: 'DRIVER' };
    mockPrisma.ride.findUnique.mockResolvedValue({
      id: 'ride-req',
      passengerId: 'pax-1',
      driverId: 'drv-1',
      status: 'REQUESTED',
      fare: 500,
    });
    await expect(rideService.confirmCashPayment('ride-req', 500, driverCaller)).rejects.toThrow(BadRequestException);

    mockPrisma.ride.findUnique.mockResolvedValue({
      id: 'ride-done',
      passengerId: 'pax-1',
      driverId: 'drv-1',
      status: 'COMPLETED',
      fare: 500,
    });
    await expect(rideService.confirmCashPayment('ride-done', 0, driverCaller)).rejects.toThrow(BadRequestException);
    await expect(rideService.confirmCashPayment('ride-done', 50, driverCaller)).rejects.toThrow(BadRequestException);
  });

  it('rejects negative fares and concurrent active rides in createRide for standard passengers', async () => {
    const paxCaller = { id: 'pax-1', role: 'PASSENGER' };
    await expect(
      rideService.createRide('pax-1', { lat: -1.28, lng: 36.82 }, { lat: -1.26, lng: 36.80 }, -100, 'STANDARD', false, undefined, paxCaller),
    ).rejects.toThrow(BadRequestException);

    mockPrisma.ride.findFirst.mockResolvedValue({ id: 'active-1', status: 'REQUESTED' });
    await expect(
      rideService.createRide('pax-1', { lat: -1.28, lng: 36.82 }, { lat: -1.26, lng: 36.80 }, 300, 'STANDARD', false, undefined, paxCaller),
    ).rejects.toThrow(ConflictException);
  });

  it('queries valid User and 1-to-1 Vehicle fields in ScheduledRideService.getPassengerRides (no 500)', async () => {
    mockPrisma.ride.findMany.mockResolvedValue([
      {
        id: 'sch-1',
        tripCode: 'SCH-ABC-1234',
        passengerId: 'pax-1',
        status: 'SCHEDULED',
        driverId: 'drv-1',
        fare: 800,
        passenger: { id: 'pax-1', fullName: 'Jane Doe', email: 'jane@example.com', phone: '+254700000001' },
        driver: {
          averageRating: 4.9,
          user: { id: 'u-drv', fullName: 'Capt John', phone: '+254700000002' },
          vehicles: { make: 'Toyota', model: 'Fielder', plateNumber: 'KDA 123A' },
        },
      },
    ]);
    const sched = new ScheduledRideService(mockPrisma, {} as any);
    const rides = await sched.getPassengerRides('pax-1');

    const queryArg = mockPrisma.ride.findMany.mock.calls[0][0];
    expect(queryArg.include.passenger.select).not.toHaveProperty('firstName');
    expect(queryArg.include.passenger.select).not.toHaveProperty('lastName');
    expect(queryArg.include.driver.include.vehicles).toBe(true);
    expect(rides[0].vehicleInfo).toBe('Toyota Fielder • KDA 123A');
    expect(rides[0].driverRating).toBe(4.9);
  });

  it('allows drivers passing driverProfile.id and resolves admin targetId in EarningsController', async () => {
    const mockPaymentService: any = {
      getWallet: jest.fn(async (id: string) => ({ balance: id === 'target-drv' ? 1250 : 500 })),
    };
    const controller = new EarningsController(mockPaymentService);

    // Driver passing their Prisma driverProfile.id should NOT get 403
    const driverRes = await controller.getEarningsBalance(
      { user: { id: 'user-drv-1', role: 'DRIVER', driverProfile: { id: 'profile-drv-1' } } },
      'profile-drv-1',
    );
    expect(driverRes.balance).toBe(500);
    expect(mockPaymentService.getWallet).toHaveBeenCalledWith('user-drv-1');

    // Admin querying another driver gets THAT driver's wallet, not their own
    const adminRes = await controller.getEarningsBalance(
      { user: { id: 'admin-1', role: 'ADMIN' } },
      'target-drv',
    );
    expect(adminRes.balance).toBe(1250);
    expect(mockPaymentService.getWallet).toHaveBeenCalledWith('target-drv');
  });
});
