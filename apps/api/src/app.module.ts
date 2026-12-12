import { Module } from '@nestjs/common';
import { AuthModule } from './auth/auth.module';
import { DatabaseModule } from './database/database.module';
import { HealthController } from './health.controller';
import { ValkeyModule } from './valkey/valkey.module';
import { WorkspacesModule } from './workspaces/workspaces.module';
import { ResourcesModule } from './resources/resources.module';
import { StorageModule } from './storage/storage.module';
import { DatabasesModule } from './databases/databases.module';
import { AppAuthModule } from './app-auth/app-auth.module';
import { StaticHostingModule } from './static-hosting/static-hosting.module';
import { ContainerHostingModule } from './container-hosting/container-hosting.module';
import { AdminModule } from './admin/admin.module';
import { ApiKeysModule } from './api-keys/api-keys.module';
import { BillingModule } from './billing/billing.module';
import { BuildsModule } from './builds/builds.module';
import { MetricsModule } from './metrics/metrics.module';
import { BetaModule } from './beta/beta.module';
import { ApplicationsModule } from './applications/applications.module';
import { CacheModule } from './cache/cache.module';
import { DeploymentsModule } from './deployments/deployments.module';
import { QueuesModule } from './queues/queues.module';
import { SchedulesModule } from './schedules/schedules.module';
import { SecretsModule } from './secrets/secrets.module';
import { RepositoriesModule } from './repositories/repositories.module';
import { PipelinesModule } from './pipelines/pipelines.module';
import { ObservabilityModule } from './observability/observability.module';
import { ReliabilityModule } from './reliability/reliability.module';
import { SupportModule } from './support/support.module';
import { SubdomainsModule } from './subdomains/subdomains.module';

@Module({
  imports: [
    DatabaseModule,
    ValkeyModule,
    AuthModule,
    WorkspacesModule,
    ResourcesModule,
    StorageModule,
    DatabasesModule,
    AppAuthModule,
    StaticHostingModule,
    ContainerHostingModule,
    AdminModule,
    ApiKeysModule,
    BillingModule,
    BuildsModule,
    MetricsModule,
    BetaModule,
    ApplicationsModule,
    DeploymentsModule,
    CacheModule,
    QueuesModule,
    SchedulesModule,
    SecretsModule,
    RepositoriesModule,
    PipelinesModule,
    ObservabilityModule,
    ReliabilityModule,
    SupportModule,
    SubdomainsModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
