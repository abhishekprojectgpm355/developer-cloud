import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { QueueProducerService } from './queue-producer.service';
import { ResourcesController } from './resources.controller';
import { ResourcesService } from './resources.service';

@Module({
  imports: [AuthModule, WorkspacesModule],
  controllers: [ResourcesController],
  providers: [QueueProducerService, ResourcesService],
  exports: [ResourcesService, QueueProducerService],
})
export class ResourcesModule {}
