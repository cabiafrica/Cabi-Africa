import { Module } from '@nestjs/common';
import { PrismaModule } from '@cabi/backend/database';
import { MatchingModule } from '../matching/matching.module';
import { ScheduledRideController } from './scheduled_ride.controller';
import { ScheduledRideService } from './scheduled_ride.service';

@Module({
  imports: [PrismaModule, MatchingModule],
  controllers: [ScheduledRideController],
  providers: [ScheduledRideService],
  exports: [ScheduledRideService],
})
export class ScheduledRideModule {}
