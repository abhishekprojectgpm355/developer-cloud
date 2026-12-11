import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { ResourcesModule } from '../resources/resources.module';
import { WorkspacesModule } from '../workspaces/workspaces.module';
import {
  StorageCapabilitiesController,
  StorageController,
  StoragePresignedController,
} from './storage.controller';
import { StorageExplorerController } from './storage-explorer.controller';
import { StorageExplorerService } from './storage-explorer.service';
import { StorageService } from './storage.service';

@Module({
  imports: [AuthModule, WorkspacesModule, ResourcesModule],
  controllers: [
    StorageCapabilitiesController,
    StorageController,
    StoragePresignedController,
    StorageExplorerController,
  ],
  providers: [StorageService, StorageExplorerService],
  exports: [StorageService, StorageExplorerService],
})
export class StorageModule {}
