import { VerificationDocumentType } from '@prisma/client';
import { IsObject, IsOptional, IsString } from 'class-validator';

export class UploadDocumentDto {
  @IsString()
  documentType: VerificationDocumentType;

  @IsString()
  userId: string;

  @IsOptional()
  @IsString()
  idNumber?: string; // For passenger ID verification

  @IsOptional()
  @IsString()
  fullName?: string; // For passenger verification
}

export class ValidateDocumentDto {
  @IsString()
  verificationId: string;

  @IsObject()
  providedFields: {
    [key: string]: string | number;
  };
}

export class DocumentVerificationResponseDto {
  id: string;
  userId: string;
  documentType: string;
  extractedFields: any;
  status: string;
  imageUrl?: string;
  createdAt: Date;
}

export class ValidationResponseDto {
  verificationId: string;
  status: string;
  allFieldsMatch: boolean;
  matchResults: Array<{
    field: string;
    provided: string | number;
    extracted: string | number;
    matched: boolean;
  }>;
}
