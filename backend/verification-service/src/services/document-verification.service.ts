import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { AiDocumentVerificationService } from './ai-document-verification.service';
import { FastRegistryVerificationService } from './fast-registry-verification.service';
import { VerificationNotificationService } from './verification-notification.service';
import {
  VerificationAuditService,
  AuditAction,
} from './verification-audit.service';
import { PrismaService } from '@cabi/backend/database';
import {
  VerificationDocumentType,
  VerificationStatus,
  UserStatus,
} from '@prisma/client';
import * as fs from 'fs/promises';
import * as path from 'path';

@Injectable()
export class DocumentVerificationService {
  private readonly logger = new Logger(DocumentVerificationService.name);
  private readonly uploadDir = path.join(process.cwd(), 'uploads', 'documents');

  constructor(
    private readonly prisma: PrismaService,
    private readonly aiService: AiDocumentVerificationService,
    private readonly fastRegistryService: FastRegistryVerificationService,
    private readonly notificationService: VerificationNotificationService,
    private readonly auditService: VerificationAuditService,
  ) {
    this.ensureUploadDir();
  }

  private async ensureUploadDir() {
    try {
      await fs.mkdir(this.uploadDir, { recursive: true });
    } catch (error) {
      this.logger.error('Error creating upload directory:', error);
    }
  }

  /**
   * Upload and process document with AI analysis
   */
  async uploadDocument(
    userId: string,
    documentType: VerificationDocumentType,
    file: Express.Multer.File,
  ): Promise<any> {
    try {
      this.logger.log(
        `Processing fast AI document upload for user ${userId}, type: ${documentType}`,
      );

      // 1. Try Fast-Path Automated Registry & Security Verification (< 3 seconds)
      const fastResult = await this.fastRegistryService.verifyDocumentFastPath(
        userId,
        documentType,
        file.buffer,
        file.originalname,
      );

      let analysis: any;
      let status: VerificationStatus;
      let rejectionReason: string | null = null;

      if (fastResult.isAutoApproved) {
        status = VerificationStatus.VERIFIED;
        analysis = {
          isValid: true,
          confidence: fastResult.confidence,
          extractedFields: fastResult.extractedData,
          processingTimeMs: fastResult.processingTimeMs,
          verificationSource: fastResult.extractedData.verificationSource,
        };
        this.logger.log(
          `[FAST-PATH APPROVED] Document ${documentType} for user ${userId} auto-approved in ${fastResult.processingTimeMs}ms`,
        );
      } else if (fastResult.status === VerificationStatus.FAILED) {
        status = VerificationStatus.FAILED;
        rejectionReason = fastResult.rejectionReason || 'Document validation failed';
        analysis = {
          isValid: false,
          confidence: fastResult.confidence,
          extractedFields: fastResult.extractedData,
          processingTimeMs: fastResult.processingTimeMs,
        };
      } else {
        // Fallback: deep multi-language OCR analysis
        analysis = await this.aiService.analyzeDocument(
          file.buffer,
          documentType as any,
        );
        this.logger.debug(`Fallback AI Analysis Result: ${JSON.stringify(analysis)}`);

        if (analysis.expiryStatus === 'EXPIRED') {
          status = VerificationStatus.FAILED;
          rejectionReason = 'Document is expired';
        } else if (analysis.confidence < 0.7) {
          status = VerificationStatus.FAILED;
          rejectionReason =
            analysis.validationErrors.length > 0
              ? analysis.validationErrors.join(', ')
              : 'Document image quality is too low';
        } else if (analysis.confidence >= 0.9 && analysis.isValid) {
          status = VerificationStatus.VERIFIED;
        } else {
          status = VerificationStatus.PENDING;
        }
      }

      // 2. Save file to persistent private storage shared with user-portal (/data/uploads/driver-docs)
      const extMap: Record<string, string> = {
        'image/jpeg': 'jpg',
        'image/jpg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
        'application/pdf': 'pdf',
      };
      const safeExt = extMap[file.mimetype] || 'jpg';
      const safeOwnerPrefix = String(userId).replace(/[^a-zA-Z0-9-]/g, '').slice(0, 16) || 'anon';
      const safeDocType = String(documentType).replace(/[^a-zA-Z0-9-]/g, '').slice(0, 24) || 'doc';
      const fileName = `${safeOwnerPrefix}_${safeDocType}_${Date.now()}.${safeExt}`;
      const baseUploadRoot = process.env.UPLOAD_STORAGE_DIR
        ? path.resolve(process.env.UPLOAD_STORAGE_DIR.trim(), 'driver-docs')
        : path.resolve(this.uploadDir, 'driver-docs');
      await fs.mkdir(baseUploadRoot, { recursive: true });
      const filePath = path.resolve(baseUploadRoot, fileName);
      if (!filePath.startsWith(baseUploadRoot + path.sep)) {
        throw new Error('Invalid file path detected');
      }
      await fs.writeFile(filePath, file.buffer);
      const documentPublicApiUrl = `/api/documents/driver-docs/${fileName}`;

      // 3. Persist DocumentVerification only for valid VerificationDocumentType enum values
      const rawDocType = String(documentType || '').toUpperCase();
      const validVerificationTypes = new Set([
        'NATIONAL_ID',
        'PASSPORT',
        'DRIVERS_LICENSE',
        'PASSENGER_ID',
        'PASSENGER_PASSPORT_PHOTO',
        'PASSENGER_SELFIE',
        'FINGERPRINT',
      ]);
      const mappedVerificationType = validVerificationTypes.has(rawDocType)
        ? (rawDocType as VerificationDocumentType)
        : rawDocType === 'LICENSE_FRONT'
          ? VerificationDocumentType.DRIVERS_LICENSE
          : rawDocType === 'ID_FRONT'
            ? VerificationDocumentType.NATIONAL_ID
            : null;

      let verification: any = {
        id: `doc_${Date.now()}`,
        userId,
        documentType: rawDocType,
        documentImageUrl: documentPublicApiUrl,
        extractedData: analysis.extractedFields as any,
        status,
        isValid: analysis.isValid,
        confidenceScore: analysis.confidence,
        verifiedAt: status === VerificationStatus.VERIFIED ? new Date() : null,
      };

      if (mappedVerificationType) {
        verification = await this.prisma.documentVerification.create({
          data: {
            userId,
            documentType: mappedVerificationType,
            documentImageUrl: documentPublicApiUrl,
            extractedData: analysis.extractedFields as any,
            status,
            isValid: analysis.isValid,
            confidenceScore: analysis.confidence,
            verifiedAt:
              status === VerificationStatus.VERIFIED ? new Date() : null,
          },
        });
      }

      // 4. Sync driver compliance document row into Prisma `documents` for Admin Driver Approval review
      const driverProfile = await this.prisma.driverProfile.findUnique({
        where: { userId },
      });

      const driverDocTypeMap: Record<string, string> = {
        DRIVERS_LICENSE: 'LICENSE_FRONT',
        LICENSE_FRONT: 'LICENSE_FRONT',
        LICENSE_BACK: 'LICENSE_BACK',
        NATIONAL_ID: 'ID_FRONT',
        ID_FRONT: 'ID_FRONT',
        ID_BACK: 'ID_BACK',
        PROFILE_PHOTO: 'PROFILE_PHOTO',
        PASSENGER_PASSPORT_PHOTO: 'PROFILE_PHOTO',
        VEHICLE_LOGBOOK: 'VEHICLE_LOGBOOK',
        VEHICLE_INSURANCE: 'VEHICLE_INSURANCE',
        VEHICLE_INSPECTION: 'VEHICLE_INSPECTION',
        POLICE_CLEARANCE: 'POLICE_CLEARANCE',
        PSV_BADGE: 'PSV_BADGE',
      };
      const mappedDriverDocType = driverDocTypeMap[rawDocType];

      if (driverProfile && mappedDriverDocType) {
        await (this.prisma.document as any).create({
          data: {
            driverProfileId: driverProfile.id,
            type: mappedDriverDocType,
            url: documentPublicApiUrl,
            status: status === VerificationStatus.FAILED ? 'REJECTED' : 'PENDING',
            rejectionReason: rejectionReason || null,
          },
        });
      }

      // 5. Never allow single-document self-upload to self-activate a driver to UserStatus.ACTIVE.
      // Keep pending drivers in PENDING for full compliance & admin approval; never reactivate SUSPENDED/REJECTED accounts.
      if (driverProfile) {
        const currentUser = await this.prisma.user.findUnique({
          where: { id: userId },
          select: { status: true, isIdentityVerified: true, phone: true, email: true },
        });
        if (
          currentUser &&
          currentUser.status !== UserStatus.SUSPENDED &&
          currentUser.status !== UserStatus.REJECTED &&
          currentUser.status !== UserStatus.ACTIVE
        ) {
          await this.prisma.user.update({
            where: { id: userId },
            data: {
              status: UserStatus.PENDING,
            },
          });

          if (status === VerificationStatus.FAILED) {
            await this.notificationService.notifyVerificationRejected(
              userId,
              currentUser.phone || '',
              currentUser.email || '',
              rejectionReason || 'Document validation failed. Please upload a clearer document.',
            );
          }
        }
      }

      // 5b. Special handling for Vehicle Documents
      if (
        (documentType as any) === 'VEHICLE_LOGBOOK' ||
        (documentType as any) === 'VEHICLE_INSURANCE'
      ) {
        const vehicle = await this.prisma.vehicle.findFirst({
          where: {
            driver_profiles: { userId },
          },
        });

        if (vehicle) {
          /* vehicle Schema doesn't have aiVerified/updatedAt
          await this.prisma.vehicle.update({
            where: { id: vehicle.id },
            data: {
              aiVerified: analysis.isValid && analysis.confidence >= 0.8,
              updatedAt: new Date(),
            },
          }); */

          // If it's a logbook, we might want to update the owner name if extracted
          if (
            (documentType as any) === 'VEHICLE_LOGBOOK' &&
            analysis.extractedFields.fullName
          ) {
            await this.prisma.vehicle.update({
              where: { id: vehicle.id },
              data: { ownerName: analysis.extractedFields.fullName },
            });
          }

          /* serviceCategories does not exist in Vehicle schema so we skip auto-assignment */
        }
      }

      // 6. Audit
      await this.auditService.log(userId, AuditAction.AI_ANALYSIS, {
        verificationId: verification.id,
        documentType,
        analysis,
        status,
      });

      return verification;
    } catch (error) {
      this.logger.error('Error in AI document processing:', error);
      throw new Error(`Failed to process document: ${error.message}`);
    }
  }

  /**
   * Admin approval/rejection of document
   */
  async adminReview(
    verificationId: string,
    status: VerificationStatus,
    rejectionReason?: string,
    categories?: string[],
  ): Promise<any> {
    const verification = await this.prisma.documentVerification.findUnique({
      where: { id: verificationId },
    });

    if (!verification) {
      throw new NotFoundException('Verification record not found');
    }

    const updated = await this.prisma.documentVerification.update({
      where: { id: verificationId },
      data: {
        status,
        verifiedAt: status === VerificationStatus.VERIFIED ? new Date() : null,
        updatedAt: new Date(),
      },
    });

    const user = await this.prisma.user.findUnique({
      where: { id: verification.userId },
    });

    if (user) {
      if (status === VerificationStatus.VERIFIED) {
        await this.notificationService.notifyVerificationApproved(
          user.id,
          user.phone || '',
          user.email || '',
        );
      } else if (status === VerificationStatus.FAILED) {
        await this.notificationService.notifyVerificationRejected(
          user.id,
          user.phone || '',
          user.email || '',
          rejectionReason || 'Document did not meet requirements',
        );
      }
    }

    // If it was a driver, update registration status too
    if (
      status === VerificationStatus.VERIFIED ||
      status === VerificationStatus.FAILED
    ) {
      const driverProfile = await this.prisma.driverProfile.findUnique({
        where: { userId: verification.userId },
      });

      if (driverProfile) {
        // Set User status based on verification
        const userStatus =
          status === VerificationStatus.VERIFIED
            ? UserStatus.ACTIVE
            : UserStatus.REJECTED;

        await this.prisma.user.update({
          where: { id: verification.userId },
          data: {
            status: userStatus,
            isIdentityVerified: status === VerificationStatus.VERIFIED,
          },
        });

        // Update vehicle categories if provided
        if (
          status === VerificationStatus.VERIFIED &&
          categories &&
          categories.length > 0
        ) {
          /* await this.prisma.vehicle.update({
            where: { driverProfileId: driverProfile.id },
            data: {
              // serviceCategories: categories,
            },
          }); */
        }
      }
    }

    return updated;
  }

  async getVerification(id: string) {
    return this.prisma.documentVerification.findUnique({
      where: { id },
    });
  }

  async getUserVerifications(userId: string) {
    return this.prisma.documentVerification.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }
}
