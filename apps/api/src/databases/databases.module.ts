import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ResourcesModule } from '../resources/resources.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import { DatabasesController } from './databases.controller';
import { DatabasesService } from './databases.service';
import { DatabaseStudioController } from './database-studio.controller';
import { DatabaseStudioService } from './database-studio.service';

@Module({
  imports: [AuthModule, WorkspacesModule, ResourcesModule],
  controllers: [DatabasesController, DatabaseStudioController],
  providers: [DatabasesService, DatabaseStudioService],
  exports: [DatabasesService, DatabaseStudioService],
})
export class DatabasesModule {}
