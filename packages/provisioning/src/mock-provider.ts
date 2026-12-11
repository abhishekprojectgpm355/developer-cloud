import {
  DeprovisionInput,
  DeprovisionResult,
  ProvisionInput,
  ProvisionResult,
  ProvisionableResourceType,
  ProvisioningError,
  ReconcileInput,
  ReconcileResult,
  ResourceProviderAdapter,
} from './types';

const ALL_TYPES: readonly ProvisionableResourceType[] = [
  'OBJECT_STORAGE',
  'POSTGRESQL',
  'APP_AUTH',
  'STATIC_SITE',
  'CONTAINER_APP',
];

function buildSimulatedMetadata(input: ProvisionInput, providerRef: string): Record<string, unknown> {
  const base = {
    simulationLabel: 'Development Simulation',
    providerMode: 'MOCK',
    providerRef,
    region: input.spec.region ?? 'local-sim-1',
    provisionedAt: new Date().toISOString(),
  };

  switch (input.type) {
    case 'OBJECT_STORAGE':
      return {
        ...base,
        simulatedEndpoint: `https://sim-storage.local/${input.workspaceId}/${input.slug}`,
        storageLimitMb: input.spec.storageMb ?? 256,
      };
    case 'POSTGRESQL':
      return {
        ...base,
        simulatedHost: `${input.slug}.sim-pg.local`,
        simulatedPort: 5432,
        storageLimitMb: input.spec.storageMb ?? 256,
        memoryLimitMb: input.spec.memoryMb ?? 256,
      };
    case 'APP_AUTH':
      return {
        ...base,
        simulatedIssuerUrl: `https://sim-auth.local/realms/${input.slug}`,
      };
    case 'STATIC_SITE':
      return {
        ...base,
        simulatedUrl: `https://${input.slug}.sim-static.local`,
      };
    case 'CONTAINER_APP':
      return {
        ...base,
        simulatedUrl: `https://${input.slug}.sim-apps.local`,
        memoryLimitMb: input.spec.memoryMb ?? 256,
        cpuMillicores: input.spec.cpuMillicores ?? 250,
      };
    default:
      return base;
  }
}

export class MockProviderAdapter implements ResourceProviderAdapter {
  readonly providerKey = 'MOCK';
  readonly displayName = 'Development Simulation';
  readonly isSimulation = true;
  readonly supportedTypes = ALL_TYPES;

  async provision(input: ProvisionInput): Promise<ProvisionResult> {
    if (input.spec.simulateFailure || input.name.toLowerCase().includes('simulate-fail')) {
      throw new ProvisioningError(
        'SIMULATED_PROVISION_FAILURE',
        `Simulated provisioning failure for ${input.type} (${input.slug})`,
        false,
      );
    }

    const transientCount = input.spec.simulateTransientFailures ?? 0;
    if (transientCount > 0 && input.attemptNumber <= transientCount) {
      throw new ProvisioningError(
        'SIMULATED_TRANSIENT_FAILURE',
        `Simulated transient failure on attempt ${input.attemptNumber} of ${transientCount}`,
        true,
      );
    }

    const providerRef = `mock_${input.type.toLowerCase()}_${input.resourceId}`;
    return {
      provider: this.providerKey,
      isSimulation: true,
      providerRef,
      metadata: buildSimulatedMetadata(input, providerRef),
    };
  }

  async deprovision(input: DeprovisionInput): Promise<DeprovisionResult> {
    if (input.spec.simulateDeleteFailure && input.attemptNumber <= 3) {
      throw new ProvisioningError(
        'SIMULATED_DEPROVISION_FAILURE',
        `Simulated deprovision failure for ${input.resourceId}`,
        true,
      );
    }

    return {
      confirmedDeleted: true,
      metadata: {
        simulationLabel: 'Development Simulation',
        deprovisionedRef: input.providerRef,
        confirmedAt: new Date().toISOString(),
      },
    };
  }

  async reconcile(input: ReconcileInput): Promise<ReconcileResult> {
    if (input.currentStatus === 'DELETED') {
      return { observedState: 'ABSENT' };
    }
    if (input.providerRef) {
      return {
        observedState: 'READY',
        metadata: {
          simulationLabel: 'Development Simulation',
          reconciledAt: new Date().toISOString(),
        },
      };
    }
    return { observedState: 'UNKNOWN' };
  }
}
