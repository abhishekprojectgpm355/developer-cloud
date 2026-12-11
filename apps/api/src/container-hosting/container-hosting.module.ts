import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { BuildsModule } from '../builds/builds.module';
import { ResourcesModule } from '../resources/resources.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { ContainerHostingController, ContainerWebhookController } from './container-hosting.controller';
import { ContainerHostingService } from './container-hosting.service';

@Module({
  imports: [AuthModule, BuildsModule, WorkspacesModule, ResourcesModule],
  controllers: [ContainerHostingController, ContainerWebhookController],
  providers: [ContainerHostingService],
})
export class ContainerHostingModule {}
