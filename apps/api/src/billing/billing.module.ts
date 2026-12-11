import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { AuthModule } from '../auth/auth.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { AdminBillingController } from './admin-billing.controller';
import { BillingCommercialService } from './billing-commercial.service';
import { BillingWebhookController } from './billing-webhook.controller';
import { BillingController } from './billing.controller';
import { BillingService } from './billing.service';

@Module({
  imports: [AuthModule, WorkspacesModule, AdminModule],
  controllers: [BillingController, AdminBillingController, BillingWebhookController],
  providers: [BillingService, BillingCommercialService],
  exports: [BillingService, BillingCommercialService],
})
export class BillingModule {}
