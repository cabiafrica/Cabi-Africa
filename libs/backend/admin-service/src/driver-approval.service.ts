import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '@cabi/backend/database';
import { DocumentStatus, UserStatus, VehicleType } from '@prisma/client';

export interface DriverDetail {
  id: string;
  name: string;
  email: string;
  phone: string;
  status: string;
  appliedAt: Date;
  documents: any[];
  vehicle: any;
  aiScore: number;
}

@Injectable()
export class DriverApprovalService {
  constructor(private readonly prisma: PrismaService) {}

  private normalizeVehicleCategory(raw?: string): VehicleType {
    const clean = String(raw || 'STANDARD').trim().toUpperCase();
    if (clean === 'PREMIUM' || clean.includes('EXECUTIVE')) return VehicleType.PREMIUM;
    if (clean === 'XL' || clean.includes('MATATU') || clean.includes('PSV') || clean.includes('DIPLOMATIC')) {
      return VehicleType.XL;
    }
    if (clean === 'BODA' || clean.includes('BODA') || clean.includes('DELIVERY')) return VehicleType.BODA;
    return VehicleType.STANDARD;
  }

  private mapDriverVehicle(vehicle: any) {
    if (!vehicle) return null;
    return {
      ...vehicle,
      plate: vehicle.plateNumber,
      serviceCategory: vehicle.type,
      aiVerified: Boolean(vehicle.logbookImageUrl && vehicle.insuranceCertificateUrl),
      allowCoDriver: Boolean(vehicle.isShared),
    };
  }

  private mapDriverDocuments(documents: any[]) {
    return (documents || []).map((doc) => ({
      id: doc.id,
      type: doc.type,
      name: String(doc.type || 'DOCUMENT').replace(/_/g, ' '),
      url: doc.url,
      status: doc.status === 'APPROVED' ? 'VERIFIED' : doc.status,
      rejectionReason: doc.rejectionReason || null,
    }));
  }

  async getPendingRegistrations() {
    const drivers = await this.prisma.user.findMany({
      where: {
        role: 'DRIVER',
        status: { in: [UserStatus.PROSPECT, UserStatus.PENDING] },
        driverProfile: { isNot: null },
      },
      include: {
        driverProfile: {
          include: {
            documents: true,
            vehicles: true,
          },
        },
        documentVerifications: {
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    return drivers.map((d: any) => {
      const confScores = (d.documentVerifications || [])
        .map((v: any) => Number(v.confidenceScore || 0))
        .filter((n: number) => n > 0);
      const avgAiScore =
        confScores.length > 0
          ? Math.round((confScores.reduce((a: number, b: number) => a + b, 0) / confScores.length) * 100)
          : d.driverProfile?.documents?.length > 0
            ? 75
            : 0;

      return {
        id: d.id,
        name: d.fullName,
        email: d.email,
        phone: d.phone,
        status: d.status,
        overallAiScore: avgAiScore,
        appliedAt: d.createdAt,
        documents: this.mapDriverDocuments(d.driverProfile?.documents || []),
        vehicle: this.mapDriverVehicle(d.driverProfile?.vehicles || null),
      };
    });
  }

  async getDriverDetails(id: string): Promise<DriverDetail> {
    const user: any = await this.prisma.user.findUnique({
      where: { id },
      include: {
        driverProfile: {
          include: {
            documents: true,
            vehicles: true,
          },
        },
        documentVerifications: {
          orderBy: { createdAt: 'desc' },
          take: 5,
        },
      },
    });

    if (!user || !user.driverProfile) {
      throw new NotFoundException('Driver profile not found');
    }

    const confScores = (user.documentVerifications || [])
      .map((v: any) => Number(v.confidenceScore || 0))
      .filter((n: number) => n > 0);
    const avgAiScore =
      confScores.length > 0
        ? Math.round((confScores.reduce((a: number, b: number) => a + b, 0) / confScores.length) * 100)
        : user.driverProfile.documents.length > 0
          ? 75
          : 0;

    return {
      id: user.id,
      name: user.fullName,
      email: user.email,
      phone: user.phone,
      status: user.status,
      appliedAt: user.createdAt,
      documents: this.mapDriverDocuments(user.driverProfile.documents),
      vehicle: this.mapDriverVehicle(user.driverProfile.vehicles || null),
      aiScore: avgAiScore,
    };
  }

  async approveDriver(id: string, category?: VehicleType | string) {
    const resolvedCategory = this.normalizeVehicleCategory(category as string);
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: {
        driverProfile: {
          include: { vehicles: true },
        },
      },
    });

    if (!user || !user.driverProfile) {
      throw new NotFoundException('Driver not found');
    }

    return await this.prisma.$transaction(async (tx) => {
      // 1. Update user status to ACTIVE & verified
      await tx.user.update({
        where: { id },
        data: { status: UserStatus.ACTIVE, isIdentityVerified: true },
      });

      // 2. Update all pending documents to APPROVED
      await tx.document.updateMany({
        where: { driverProfileId: user.driverProfile!.id, status: DocumentStatus.PENDING },
        data: { status: DocumentStatus.APPROVED },
      });

      // 3. Update vehicle category if a vehicle is linked
      if (user.driverProfile!.vehicles) {
        await tx.vehicle.update({
          where: { id: user.driverProfile!.vehicles.id },
          data: { type: resolvedCategory },
        });
      }

      return { success: true, category: resolvedCategory };
    });
  }

  async rejectDriver(id: string, reason: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      include: { driverProfile: true },
    });

    if (!user || !user.driverProfile) {
      throw new NotFoundException('Driver not found');
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id },
        data: { status: UserStatus.REJECTED },
      });

      await tx.document.updateMany({
        where: { driverProfileId: user.driverProfile!.id, status: DocumentStatus.PENDING },
        data: { status: DocumentStatus.REJECTED, rejectionReason: reason },
      });
    });

    return { success: true };
  }
}
