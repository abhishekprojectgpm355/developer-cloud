import { Module } from '@nestjs/common';
import { AdminModule } from '../admin/admin.module';
import { AuthModule } from '../auth/auth.module';
import { AdminBetaController, BetaPublicController } from './beta.controller';
import { BetaService } from './beta.service';

@Module({
  imports: [AuthModule, AdminModule],
  controllers: [BetaPublicController, AdminBetaController],
  providers: [BetaService],
  exports: [BetaService],
})
export class BetaModule {}
