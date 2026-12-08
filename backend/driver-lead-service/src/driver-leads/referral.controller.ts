import { Controller, Get, Put, Body, UseGuards, Req, ForbiddenException } from '@nestjs/common';
import { ReferralService } from '../referral.service';
import { UpdateReferralFormulaDto } from './dto/update-referral-formula.dto';
import { JwtAuthGuard } from './jwt-auth.guard';

@UseGuards(JwtAuthGuard)
@Controller('admin/referral')
export class ReferralController {
  constructor(private readonly referralService: ReferralService) { }

  private assertAdmin(req: any): void {
    const role = String(req?.user?.role || '').toUpperCase();
    if (!['ADMIN', 'SUPER_ADMIN'].includes(role)) {
      throw new ForbiddenException('Administrator privileges required for referral formula management.');
    }
  }

  /**
   * Retrieves the current Referral Program fee distribution formula.
   * Corresponds to US-003.
   */
  @Get('formula')
  getFormula(@Req() req: any) {
    this.assertAdmin(req);
    return this.referralService.getFeeFormula();
  }

  @Put('formula')
  updateFormula(@Req() req: any, @Body() updateReferralFormulaDto: UpdateReferralFormulaDto) {
    this.assertAdmin(req);
    return this.referralService.updateFeeFormula(updateReferralFormulaDto);
  }
}