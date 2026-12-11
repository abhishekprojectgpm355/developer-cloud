const RESOURCE_TYPE_LABELS: Record<string, string> = {
  POSTGRESQL: 'PostgreSQL',
  OBJECT_STORAGE: 'Object Storage',
  APP_AUTH: 'Authentication',
  STATIC_SITE: 'Static Hosting',
  CONTAINER_APP: 'Container Hosting',
  CACHE_INSTANCE: 'Cache',
  MESSAGE_QUEUE: 'Message Queue',
  SCHEDULED_JOB: 'Scheduled Job',
};

const STATUS_LABELS: Record<string, string> = {
  READY: 'Ready',
  ACTIVE: 'Active',
  HEALTHY: 'Healthy',
  DEGRADED: 'Degraded',
  UNHEALTHY: 'Unhealthy',
  STOPPED: 'Stopped',
  STALE: 'Stale',
  UNAVAILABLE: 'Unavailable',
  PROVISIONING: 'Provisioning',
  FAILED: 'Failed',
  BLOCKED: 'Blocked',
  CANCELLED: 'Cancelled',
  SUCCEEDED: 'Succeeded',
  QUEUED: 'Queued',
  RUNNING: 'Running',
  PENDING: 'Pending',
  PENDING_APPROVAL: 'Pending approval',
  APPROVED: 'Approved',
  REJECTED: 'Rejected',
  OPEN: 'Open',
  ACKNOWLEDGED: 'Acknowledged',
  RESOLVED: 'Resolved',
  REVOKED: 'Revoked',
  DELETING: 'Deleting',
  DELETED: 'Deleted',
  DRAFT: 'Draft',
  ROTATE_CREDENTIALS: 'Rotate credentials',
  PROVISION: 'Provision resource',
  DEPROVISION: 'Remove resource',
  RETRY_PROVISION: 'Retry provisioning',
  RECONCILE: 'Reconcile state',
  'pipeline_run.succeeded': 'Pipeline completed',
  pipeline_run_succeeded: 'Pipeline completed',
  'pipeline_run.blocked': 'Pipeline blocked',
  pipeline_run_blocked: 'Pipeline blocked',
  'pipeline_run.triggered': 'Pipeline triggered',
  'pipeline_run.approved': 'Deployment approved',
  'pipeline_run.rejected': 'Deployment rejected',
  VOLATILE_LRU: 'Least recently used (expiring keys)',
  ALLKEYS_LRU: 'Least recently used (all keys)',
  NOEVICTION: 'No eviction',
  AES_256_GCM_ENV_KEY: 'AES-256-GCM encryption',
  LOCAL_MANAGED_GIT: 'Managed Git',
  TRUSTED_FIXTURE_PIPELINE: 'Trusted template pipeline',
  SKIP: 'Skip overlapping run',
  ALLOW: 'Allow overlapping run',
};

export function formatResourceTypeLabel(type: string): string {
  return RESOURCE_TYPE_LABELS[type] ?? type;
}

export function formatStatusLabel(status: string): string {
  return STATUS_LABELS[status] ?? status;
}

export function formatMetricStat(value: number | null, unit: string | null): string {
  if (value === null || !Number.isFinite(value)) return 'Unavailable';
  if (unit === 'bytes') {
    if (value >= 1024 * 1024) return `${(value / (1024 * 1024)).toFixed(2)} MiB`;
    if (value >= 1024) return `${(value / 1024).toFixed(1)} KiB`;
    return `${value} B`;
  }
  if (unit === 'percent') return `${value.toFixed(2)}%`;
  if (unit === 'ms') return `${Math.round(value)} ms`;
  return unit ? `${value.toLocaleString()} ${unit}` : value.toLocaleString();
}
