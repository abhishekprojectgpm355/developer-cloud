import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { StaticHostingModule } from '../static-hosting/static-hosting.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { PipelinesController } from './pipelines.controller';
import { PipelinesService } from './pipelines.service';

@Module({
  imports: [AuthModule, WorkspacesModule, StaticHostingModule],
  controllers: [PipelinesController],
  providers: [PipelinesService],
  exports: [PipelinesService],
})
export class PipelinesModule {}
