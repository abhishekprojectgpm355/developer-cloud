import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { AuthModule } from '../auth/auth.module';
import { OperationsReliabilityService } from './operations-reliability.service';
import { PlatformBackupService } from './platform-backup.service';
import { ReliabilityController } from './reliability.controller';

@Module({
  imports: [AuthModule, AdminModule],
  controllers: [ReliabilityController],
  providers: [PlatformBackupService, OperationsReliabilityService],
  exports: [PlatformBackupService, OperationsReliabilityService],
})
export class ReliabilityModule {}
