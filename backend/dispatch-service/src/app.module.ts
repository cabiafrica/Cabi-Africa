import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { DispatchModule } from '@cabi/backend/dispatch-service';
import { PrismaModule } from '@cabi/backend/database';
import { UserModule } from '@cabi/backend/user-service';
import { SettingsModule } from '@cabi/backend/settings';
import { RideModule } from './ride/ride.module';
import { MatchingModule } from './matching/matching.module';
import { BadgeModule } from './badge/badge.module';
import { BadgeController } from './badge/badge.controller';
import { AdminBadgeController } from './badge/admin-badge.controller';
import { CommissionModule } from './commission/commission.module';
import { CommissionController } from './commission/commission.controller';
import { SafetyModule } from './safety/safety.module';
import { ChatModule } from './chat/chat.module';
import { VoiceModule } from './voice/voice.module';
import { UssdModule } from './ussd/ussd.module';
import { CorporateModule } from './corporate/corporate.module';
import { LostAndFoundModule } from './lost-and-found/lost-and-found.module';
import { DisputeModule } from './dispute/dispute.module';
import { WelfareModule } from './welfare/welfare.module';
import { WealthModule } from './wealth/wealth.module';
import { PricingModule } from './pricing/pricing.module';
import { ScheduledRideModule } from './scheduled-ride/scheduled_ride.module';
import { HealthController } from './health/health.controller';
import { MockTripService } from './mock-trip.service';

@Module({
    imports: [
        ConfigModule.forRoot({ isGlobal: true }),
        PrismaModule,
        RideModule,
        MatchingModule,
        BadgeModule,
        CommissionModule,
        UserModule,
        SafetyModule,
        ChatModule,
        VoiceModule,
        UssdModule,
        CorporateModule,
        LostAndFoundModule,
        DisputeModule,
        SettingsModule,
        WelfareModule,
        WealthModule,
        DispatchModule,
        PricingModule,
        ScheduledRideModule
    ],
    controllers: [BadgeController, AdminBadgeController, CommissionController, HealthController],
    providers: [MockTripService],
})
export class AppModule { }
