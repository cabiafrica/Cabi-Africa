import { Module } from '@nestjs/common';
import { EarningsController, PaymentController } from './payment.controller';
import { PaymentService } from './payment.service';

@Module({
  controllers: [PaymentController, EarningsController],
  providers: [PaymentService],
  exports: [PaymentService],
})
export class PaymentModule {}
