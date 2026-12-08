import { IsOptional, IsString } from 'class-validator';
import { ApiProperty } from '@nestjs/swagger';

export class ForgotPasswordDto {
  @ApiProperty({ example: 'user@cabi.africa', description: 'Email or phone number of the user', required: false })
  @IsOptional()
  @IsString()
  identifier?: string;

  @ApiProperty({ example: 'user@cabi.africa', description: 'The email address of the user', required: false })
  @IsOptional()
  @IsString()
  email?: string;

  @ApiProperty({ example: '+254712345678', description: 'The phone number of the user', required: false })
  @IsOptional()
  @IsString()
  phone?: string;
}
