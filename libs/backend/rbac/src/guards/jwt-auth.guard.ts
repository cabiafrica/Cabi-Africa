import { Injectable, CanActivate, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { PrismaService } from '@cabi/backend/database';
import { PermissionService } from '../services/permission.service';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';

@Injectable()
export class JwtAuthGuard implements CanActivate {
    constructor(
        private readonly jwtService: JwtService,
        private readonly prisma: PrismaService,
        private readonly permissionService: PermissionService,
        private readonly reflector: Reflector,
    ) { }

    async canActivate(context: ExecutionContext): Promise<boolean> {
        // 1. Check if route is public using standard reflector lookup
        const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
            context.getHandler(),
            context.getClass(),
        ]) || this.reflector.get<boolean>(IS_PUBLIC_KEY, context.getHandler());
        
        if (isPublic) {
            return true;
        }

        const request = context.switchToHttp().getRequest();
        
        // Handle cases where the request is from a known safe internal service
        // or has already been authenticated by a gateway
        const authHeader = request.headers.authorization;

        if (!authHeader || !authHeader.startsWith('Bearer ')) {
            throw new UnauthorizedException('No authorization token provided');
        }

        const token = authHeader.substring(7);

        try {
            const payload = await this.jwtService.verifyAsync(token, {
                algorithms: ['HS256'],
            });
            
            // Load user from database to ensure they still exist and get updated roles/permissions
            const user = await this.prisma.user.findUnique({
                where: { id: payload.sub },
                include: {
                    userRoles: {
                        include: { role: true }
                    },
                    userPermissions: true,
                    driverProfile: true
                }
            });

            if (!user) {
                throw new UnauthorizedException('User not found');
            }

            const privacy = (user.privacySettings as Record<string, any>) || {};
            if (user.status === 'SUSPENDED' || user.status === 'REJECTED' || privacy.isSuspended === true || privacy.deleted === true) {
                throw new UnauthorizedException('Account is suspended or deactivated');
            }

            // Revoke tokens issued prior to a password reset/change
            const passwordChangedAt = (user as any).passwordChangedAt
                ? new Date((user as any).passwordChangedAt)
                : null;
            if (passwordChangedAt && typeof payload.iat === 'number') {
                const changedAtSec = Math.floor(passwordChangedAt.getTime() / 1000);
                if (payload.iat < changedAtSec - 2) {
                    throw new UnauthorizedException('Session expired after password change. Please sign in again.');
                }
            }

            // Flatten permissions
            const permissionsSet = await this.permissionService.getUserPermissions(user.id);

            // Strip credential and secret columns before attaching to request.user
            const {
                password: _password,
                twoFactorSecret: _twoFactorSecret,
                recoveryCodes: _recoveryCodes,
                phoneOtpCode: _phoneOtpCode,
                phoneOtpExpires: _phoneOtpExpires,
                forgotEmailOtp: _forgotEmailOtp,
                forgotEmailOtpExpires: _forgotEmailOtpExpires,
                resetPasswordToken: _resetPasswordToken,
                resetPasswordOtpHash: _resetPasswordOtpHash,
                resetPasswordExpires: _resetPasswordExpires,
                resetPasswordAttempts: _resetPasswordAttempts,
                ...safeUser
            } = user as any;

            // Attach sanitized user to request with flat permissions array
            request.user = {
                ...safeUser,
                identityVerified: payload.identityVerified === true,
                permissions: Array.from(permissionsSet)
            };

            return true;
        } catch (error: any) {
            if (error instanceof UnauthorizedException) {
                throw error;
            }
            console.error('JWT Verification failed:', error?.message);
            throw new UnauthorizedException('Invalid or expired token');
        }
    }
}

