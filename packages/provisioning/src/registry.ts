import { PlatformDataPlaneAdapter } from './async-services-provider';
import { ContainerProviderAdapter } from './container-provider';
import { KeycloakProviderAdapter } from './keycloak-provider';
import { MockProviderAdapter } from './mock-provider';
import { PostgresProviderAdapter } from './postgres-provider';
import { SeaweedFsProviderAdapter } from './seaweedfs-provider';
import { StaticHostingProviderAdapter } from './static-hosting-provider';
import {
  CapacityAdmissionDecision,
  CapacityAdmissionEvaluator,
  CapacityAdmissionRequest,
  ProvisionableResourceType,
  ResourceProviderAdapter,
} from './types';

export class ProviderRegistry {
  private readonly adapters = new Map<string, ResourceProviderAdapter>();

  constructor(
    initialAdapters: readonly ResourceProviderAdapter[] = [
      new MockProviderAdapter(),
      new SeaweedFsProviderAdapter(),
      new PostgresProviderAdapter(),
      new KeycloakProviderAdapter(),
      new StaticHostingProviderAdapter(),
      new ContainerProviderAdapter(),
      new PlatformDataPlaneAdapter(),
    ],
  ) {
    for (const adapter of initialAdapters) {
      this.register(adapter);
    }
  }

  register(adapter: ResourceProviderAdapter): void {
    this.adapters.set(adapter.providerKey.toUpperCase(), adapter);
  }

  get(providerKey: string): ResourceProviderAdapter {
    const adapter = this.adapters.get(providerKey.toUpperCase());
    if (!adapter) {
      throw new Error(`Unsupported provisioning provider: ${providerKey}`);
    }
    return adapter;
  }

  resolveForType(type: ProvisionableResourceType, preferredProvider = 'MOCK'): ResourceProviderAdapter {
    const adapter = this.get(preferredProvider);
    if (!adapter.supportedTypes.includes(type)) {
      throw new Error(`Provider ${adapter.providerKey} does not support resource type ${type}`);
    }
    return adapter;
  }

  listProviders(): Array<{ key: string; displayName: string; isSimulation: boolean }> {
    return Array.from(this.adapters.values()).map((a) => ({
      key: a.providerKey,
      displayName: a.displayName,
      isSimulation: a.isSimulation,
    }));
  }
}

export class DefaultCapacityAdmissionEvaluator implements CapacityAdmissionEvaluator {
  async evaluate(_request: CapacityAdmissionRequest): Promise<CapacityAdmissionDecision> {
    // Local development simulation admits all quota-approved requests.
    // Real cluster/host capacity checks plug in here without changing quota logic.
    return { admitted: true };
  }
}
