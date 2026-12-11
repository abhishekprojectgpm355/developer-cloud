import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ResourcesModule } from '../resources/resources.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { StaticHostingController } from './static-hosting.controller';
import { StaticHostingService } from './static-hosting.service';

@Module({
  imports: [AuthModule, WorkspacesModule, ResourcesModule],
  controllers: [StaticHostingController],
  providers: [StaticHostingService],
  exports: [StaticHostingService],
})
export class StaticHostingModule {}
