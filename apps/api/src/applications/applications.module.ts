import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ResourcesModule } from '../resources/resources.module';
import { StaticHostingModule } from '../static-hosting/static-hosting.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import {
  ApplicationsController,
  ApplicationTemplatesController,
} from './applications.controller';
import { ApplicationsService } from './applications.service';

@Module({
  imports: [AuthModule, WorkspacesModule, ResourcesModule, StaticHostingModule],
  controllers: [ApplicationTemplatesController, ApplicationsController],
  providers: [ApplicationsService],
  exports: [ApplicationsService],
})
export class ApplicationsModule {}
