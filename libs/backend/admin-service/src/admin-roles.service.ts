import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { CreateRoleDto } from './dto/create-role.dto';
import { UpdateRoleDto } from './dto/update-role.dto';
import { PrismaService } from '@cabi/backend/database';
import { RoleType, Platform, Permission } from '@prisma/client';

/**
 * Service handling role CRUD operations using Prisma.
 */
@Injectable()
export class AdminRolesService {
    constructor(private prisma: PrismaService) { }

    private isSuperAdminCaller(callerUser?: any): boolean {
        if (!callerUser) return false;
        if (String(callerUser.role || '').toUpperCase() === 'SUPER_ADMIN') return true;
        const now = new Date();
        return (
            Array.isArray(callerUser.userRoles) &&
            callerUser.userRoles.some(
                (ur: any) =>
                    ur?.isActive !== false &&
                    ur?.role?.isActive !== false &&
                    (!ur?.expiresAt || new Date(ur.expiresAt) > now) &&
                    (String(ur?.role?.type || '').toUpperCase() === 'SUPER_ADMIN' ||
                        String(ur?.role?.name || '').toUpperCase() === 'SUPER_ADMIN')
            )
        );
    }

    async findAll() {
        return this.prisma.role.findMany({
            orderBy: { name: 'asc' }
        });
    }

    async findOne(id: string) {
        const role = await this.prisma.role.findUnique({
            where: { id }
        });
        if (!role) {
            throw new NotFoundException(`Role with ID ${id} not found`);
        }
        return role;
    }

    async create(dto: CreateRoleDto, callerUser?: any) {
        const requestedType = (dto.type as RoleType) || RoleType.ADMIN;
        if (
            (requestedType === RoleType.SUPER_ADMIN || String(dto.name || '').toUpperCase() === 'SUPER_ADMIN') &&
            !this.isSuperAdminCaller(callerUser)
        ) {
            throw new ForbiddenException('Only a verified Super Administrator can create a SUPER_ADMIN role.');
        }

        return this.prisma.role.create({
            data: {
                name: dto.name,
                displayName: dto.displayName || dto.name,
                description: dto.description,
                type: requestedType,
                platform: (dto.platform as Platform) || Platform.ADMIN_PANEL,
                permissions: dto.permissions as Permission[]
            }
        });
    }

    async update(id: string, dto: UpdateRoleDto, callerUser?: any) {
        const role = await this.findOne(id);
        const isProtectedRole = role.isSystem || role.type === RoleType.SUPER_ADMIN || role.name === 'SUPER_ADMIN';
        if (isProtectedRole && !this.isSuperAdminCaller(callerUser)) {
            throw new ForbiddenException(`Protected system role '${role.name}' can only be modified by a Super Administrator.`);
        }

        return this.prisma.role.update({
            where: { id },
            data: {
                ...(dto.name && !role.isSystem && { name: dto.name }),
                ...(dto.displayName && { displayName: dto.displayName }),
                ...(dto.description && { description: dto.description }),
                ...(dto.permissions && { permissions: dto.permissions as Permission[] }),
                ...(dto.isActive !== undefined && !isProtectedRole && { isActive: dto.isActive }),
            }
        });
    }

    async remove(id: string, callerUser?: any) {
        const role = await this.findOne(id);
        if (role.isSystem || role.type === RoleType.SUPER_ADMIN || role.name === 'SUPER_ADMIN' || role.name === 'ADMIN') {
            throw new ForbiddenException(`CRITICAL: System role '${role.name}' cannot be deleted.`);
        }
        if (!this.isSuperAdminCaller(callerUser) && role.type === RoleType.ADMIN) {
            throw new ForbiddenException('Only a verified Super Administrator can delete an administrative role.');
        }
        return this.prisma.role.delete({
            where: { id }
        });
    }
}
