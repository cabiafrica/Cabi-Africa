import { IsOptional, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ResetPasswordDto {
  @ApiProperty({ example: 'a1b2c3...', description: 'Reset link token or 6-digit OTP', required: false })
  @IsOptional()
  @IsString()
  token?: string;

  @ApiProperty({ example: '123456', description: '6-digit verification OTP code', required: false })
  @IsOptional()
  @IsString()
  otp?: string;

  @ApiProperty({ example: 'user@cabi.africa', description: 'Email or phone identifier (required with 6-digit OTP)', required: false })
  @IsOptional()
  @IsString()
  identifier?: string;

  @ApiProperty({ example: 'user@cabi.africa', description: 'Email address (optional alias for identifier)', required: false })
  @IsOptional()
  @IsString()
  email?: string;

  @ApiProperty({ example: '+254712345678', description: 'Phone number (optional alias for identifier)', required: false })
  @IsOptional()
  @IsString()
  phone?: string;

  @ApiProperty({ example: 'StrongPass@2026', description: 'The new password', required: false })
  @IsOptional()
  @IsString()
  newPassword?: string;

  @ApiProperty({ example: 'StrongPass@2026', description: 'Alias for newPassword used by web clients', required: false })
  @IsOptional()
  @IsString()
  password?: string;
}
