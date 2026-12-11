import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ResourcesModule } from '../resources/resources.module';
import { AdminController } from './admin.controller';
import { AdminMfaService } from './admin-mfa.service';
import { AdminService } from './admin.service';
import { PlatformAdminGuard } from './platform-admin.guard';

@Module({
  imports: [AuthModule, ResourcesModule],
  controllers: [AdminController],
  providers: [AdminService, AdminMfaService, PlatformAdminGuard],
  exports: [AdminService, AdminMfaService],
})
export class AdminModule {}
