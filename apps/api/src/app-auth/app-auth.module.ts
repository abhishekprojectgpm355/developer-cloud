import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ResourcesModule } from '../resources/resources.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { AppAuthController } from './app-auth.controller';
import { AppAuthService } from './app-auth.service';
import { AdvancedAuthController } from './advanced-auth.controller';
import { AdvancedAuthService } from './advanced-auth.service';
import {
  AppAuthAppearanceController,
  PublicAuthBrandingController,
} from './auth-appearance.controller';
import { AuthAppearanceService } from './auth-appearance.service';
import { EmailDeliveryService } from './email-delivery.service';

@Module({
  imports: [AuthModule, WorkspacesModule, ResourcesModule],
  controllers: [
    AppAuthController,
    AppAuthAppearanceController,
    PublicAuthBrandingController,
    AdvancedAuthController,
  ],
  providers: [AppAuthService, AuthAppearanceService, AdvancedAuthService, EmailDeliveryService],
  exports: [AppAuthService, AuthAppearanceService, AdvancedAuthService, EmailDeliveryService],
})
export class AppAuthModule {}
