import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  HttpCode,
  Post,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import * as jwt from 'jsonwebtoken';
import { NotificationService } from '@cabi/backend/notification-service';

interface RegisterDeviceTokenDto {
  token: string;
  platform?: 'ANDROID' | 'IOS' | 'WEB' | string;
  appType?: 'DRIVER' | 'PASSENGER' | string;
  deviceInfo?: string;
}

@Controller('dispatch/device-tokens')
export class DeviceTokenController {
  constructor(private readonly notificationService: NotificationService) {}

  private assertUserId(req: any): string {
    let user = req?.user;
    if (!user && req?.headers?.authorization?.startsWith('Bearer ')) {
      const token = req.headers.authorization.substring(7);
      const secret =
        process.env.JWT_SECRET ||
        (process.env.NODE_ENV !== 'production'
          ? 'dev-only-jwt-secret-do-not-use-in-prod'
          : '');
      if (secret) {
        try {
          user = jwt.verify(token, secret) as any;
        } catch {
          user = null;
        }
      }
    }
    const userId = user?.userId || user?.sub || user?.id;
    if (!userId) {
      throw new UnauthorizedException('Authentication required to manage push tokens');
    }
    return String(userId);
  }

  @Post()
  @HttpCode(200)
  async register(@Req() req: any, @Body() body: RegisterDeviceTokenDto) {
    const userId = this.assertUserId(req);
    const token = String(body?.token || '').trim();
    if (!token || token.length < 20) {
      throw new BadRequestException('Valid device push token is required');
    }
    return this.notificationService.registerDeviceToken({
      userId,
      token,
      platform: body?.platform || 'ANDROID',
      appType: body?.appType || 'PASSENGER',
      deviceInfo: body?.deviceInfo,
    });
  }

  @Delete()
  @HttpCode(200)
  async unregister(@Req() req: any, @Body() body?: { token?: string }) {
    const userId = this.assertUserId(req);
    return this.notificationService.unregisterDeviceToken(userId, body?.token);
  }
}
