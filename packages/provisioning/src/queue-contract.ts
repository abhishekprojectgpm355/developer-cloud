export const RESOURCE_OPERATIONS_QUEUE = 'resource-operations';

export const RESOURCE_JOB_NAMES = {
  PROVISION: 'resource.provision',
  DEPROVISION: 'resource.deprovision',
  RECONCILE: 'resource.reconcile',
} as const;

export const OUTBOX_EVENT_TYPES = {
  PROVISION_REQUESTED: 'resource.provision.requested',
  DEPROVISION_REQUESTED: 'resource.deprovision.requested',
} as const;

export interface ResourceOperationJobPayload {
  outboxEventId?: string;
  workspaceId: string;
  resourceId: string;
  operationId: string;
  operationType: 'PROVISION' | 'DEPROVISION' | 'RETRY_PROVISION' | 'RETRY_DEPROVISION' | 'RECONCILE';
}
