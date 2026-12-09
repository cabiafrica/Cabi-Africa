import { Module } from '@nestjs/common';
import { PrismaModule } from '@cabi/backend/database';
import {
  EarningsController,
  PaymentController,
  PayoutMethodsController,
  PayoutsController,
} from './payment.controller';
import { PaymentService } from './payment.service';

@Module({
  imports: [PrismaModule],
  controllers: [
    PaymentController,
    EarningsController,
    PayoutsController,
    PayoutMethodsController,
  ],
  providers: [PaymentService],
  exports: [PaymentService],
})
export class PaymentModule {}
