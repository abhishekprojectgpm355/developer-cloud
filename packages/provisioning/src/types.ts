export type ProvisionableResourceType =
  | 'OBJECT_STORAGE'
  | 'POSTGRESQL'
  | 'APP_AUTH'
  | 'STATIC_SITE'
  | 'CONTAINER_APP'
  | 'CACHE_INSTANCE'
  | 'MESSAGE_QUEUE'
  | 'SCHEDULED_JOB';

export interface ResourceSpecInput {
  storageMb?: number;
  memoryMb?: number;
  cpuMillicores?: number;
  region?: string;
  subdomainLabel?: string;
  defaultHostname?: string;
  approvedImageKey?: string;
  containerPort?: number;
  healthCheckPath?: string;
  simulateFailure?: boolean;
  simulateTransientFailures?: number;
  simulateDeleteFailure?: boolean;
}

export interface ProvisionInput {
  workspaceId: string;
  projectId: string;
  environmentId: string;
  resourceId: string;
  operationId: string;
  name: string;
  slug: string;
  type: ProvisionableResourceType;
  spec: ResourceSpecInput;
  attemptNumber: number;
}

export interface ProvisionResult {
  provider: string;
  isSimulation: boolean;
  providerRef: string;
  metadata: Record<string, unknown>;
  encryptedCredential?: string;
}

export interface DeprovisionInput {
  workspaceId: string;
  resourceId: string;
  operationId: string;
  type: ProvisionableResourceType;
  providerRef: string | null;
  spec: ResourceSpecInput;
  attemptNumber: number;
}

export interface DeprovisionResult {
  confirmedDeleted: boolean;
  metadata?: Record<string, unknown>;
}

export interface ReconcileInput {
  workspaceId: string;
  resourceId: string;
  type: ProvisionableResourceType;
  providerRef: string | null;
  currentStatus: string;
}

export interface ReconcileResult {
  observedState: 'READY' | 'ABSENT' | 'UNKNOWN';
  metadata?: Record<string, unknown>;
}

export class ProvisioningError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly retryable: boolean = true,
  ) {
    super(message);
    this.name = 'ProvisioningError';
  }
}

export interface ResourceProviderAdapter {
  readonly providerKey: string;
  readonly displayName: string;
  readonly isSimulation: boolean;
  readonly supportedTypes: readonly ProvisionableResourceType[];
  provision(input: ProvisionInput): Promise<ProvisionResult>;
  deprovision(input: DeprovisionInput): Promise<DeprovisionResult>;
  reconcile(input: ReconcileInput): Promise<ReconcileResult>;
}

export interface CapacityAdmissionRequest {
  workspaceId: string;
  provider: string;
  resourceType: ProvisionableResourceType;
  storageMb: number;
  memoryMb: number;
  cpuMillicores: number;
}

export interface CapacityAdmissionDecision {
  admitted: boolean;
  reason?: string;
}

export interface CapacityAdmissionEvaluator {
  evaluate(request: CapacityAdmissionRequest): Promise<CapacityAdmissionDecision>;
}
