import { Controller, Get, Post, Patch, Delete, Param, Body, UseGuards } from '@nestjs/common';
import { OrganizationService } from './organization.service';
import { JwtAuthGuard } from '@cabi/backend/rbac';
import { AdminPermissionGuard } from './admin-permission.guard';
import { Permissions } from './permissions.decorator';

@Controller('v1/organizations')
@UseGuards(JwtAuthGuard, AdminPermissionGuard)
export class OrganizationController {
  constructor(private readonly orgService: OrganizationService) {}

  @Patch(':orgId/members/:userId/distress-responder')
  @Permissions('ORGANIZATION_EDIT')
  async updateDistressResponder(
    @Param('orgId') orgId: string,
    @Param('userId') userId: string,
    @Body('isDistressResponder') isDistressResponder: boolean,
  ) {
    return this.orgService.updateDistressResponder(orgId, userId, Boolean(isDistressResponder));
  }

  @Get(':orgId/subgroups')
  @Permissions('ORGANIZATION_VIEW')
  async getSubgroups(@Param('orgId') orgId: string) {
    return this.orgService.getSubgroups(orgId);
  }

  @Get(':orgId/subgroups/:subgroupId')
  @Permissions('ORGANIZATION_VIEW')
  async getSubgroupDetails(
    @Param('orgId') orgId: string,
    @Param('subgroupId') subgroupId: string,
  ) {
    return this.orgService.getSubgroupDetails(orgId, subgroupId);
  }

  @Post(':orgId/subgroups')
  @Permissions('ORGANIZATION_EDIT')
  async createSubgroup(
    @Param('orgId') orgId: string,
    @Body('name') name: string,
    @Body('features') features?: string[],
  ) {
    return this.orgService.createSubgroup(orgId, name, features);
  }

  @Patch('subgroups/:subgroupId')
  @Permissions('ORGANIZATION_EDIT')
  async updateSubgroup(
    @Param('subgroupId') subgroupId: string,
    @Body() data: { name?: string; features?: string[]; email?: string; phone?: string; address?: string },
  ) {
    return this.orgService.updateSubgroup(subgroupId, data);
  }

  @Delete('subgroups/:subgroupId')
  @Permissions('ORGANIZATION_EDIT')
  async deleteSubgroup(@Param('subgroupId') subgroupId: string) {
    return this.orgService.deleteSubgroup(subgroupId);
  }
}
