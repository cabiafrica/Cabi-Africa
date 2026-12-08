import { IsBoolean, IsNumber, IsOptional, IsString } from 'class-validator';

export class UploadPassengerIdDto {
  @IsString()
  userId: string;

  @IsString()
  idNumber: string;

  @IsString()
  fullName: string;
}

export class UploadCertificateOfGoodConductDto {
  @IsString()
  userId: string;

  @IsOptional()
  @IsString()
  certificateNumber?: string;

  @IsString()
  fullName: string;
}

export class UploadPassengerPhotoDto {
  @IsString()
  userId: string;
}

export class UploadPassengerSelfieDto {
  @IsString()
  userId: string;

  @IsString()
  documentVerificationId: string;
}

export class UploadFingerprintDto {
  @IsString()
  userId: string;

  @IsString()
  fingerprintData: string;
}

export class PassengerVerificationStatusDto {
  userId: string;
  isVerified: boolean;
  verificationLevel: 'NONE' | 'BASIC' | 'SELFIE' | 'BIOMETRIC';
  remainingFreeTrips: number;
  requiresVerification: boolean;
  requiredDocuments: string[];
  message?: string;
}

export class CompletePassengerVerificationDto {
  @IsString()
  userId: string;

  @IsString()
  idDocumentId: string;

  @IsString()
  photoDocumentId: string;

  @IsOptional()
  @IsString()
  selfieDocumentId?: string;

  @IsOptional()
  @IsString()
  fingerprintData?: string;
}

export class AdminVerificationConfigDto {
  @IsBoolean()
  requireNationalId: boolean;

  @IsBoolean()
  requirePassengerPhoto: boolean;

  @IsBoolean()
  requireSelfieVerification: boolean;

  @IsBoolean()
  requireFingerprint: boolean;

  @IsNumber()
  selfieReverificationDays: number;

  @IsNumber()
  fingerprintReverificationDays: number;

  @IsNumber()
  maxTripsBeforeVerification: number;

  @IsNumber()
  maxTripsWithUnverified: number;

  @IsBoolean()
  autoVerifyOnDocumentUpload: boolean;

  @IsBoolean()
  requireAdminApproval: boolean;
}

export class SearchVerifiedPassengersDto {
  @IsOptional()
  @IsString()
  searchTerm?: string;

  @IsOptional()
  @IsString()
  verificationLevel?: 'BASIC' | 'SELFIE' | 'BIOMETRIC';

  @IsOptional()
  @IsNumber()
  page?: number;

  @IsOptional()
  @IsNumber()
  limit?: number;
}

export class ApproveVerificationDto {
  @IsString()
  adminId: string;

  @IsOptional()
  @IsString()
  notes?: string;
}

export class RejectVerificationDto {
  @IsString()
  adminId: string;

  @IsString()
  reason: string;
}
