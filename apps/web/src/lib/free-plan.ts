/**
 * Authoritative presentation mapping for the active FREE (planv_free_v1) plan
 * and beta feature gate labels. Kept in sync with database planv_free_v1.
 */
export const FREE_PLAN_SPEC = {
  code: 'FREE',
  version: 'v1',
  name: 'Free Local Preview Plan',
  priceLabel: 'INR 0.00',
  maxTotalResources: 10,
  services: [
    {
      key: 'objectStorage',
      title: 'Object Storage',
      quota: '3 buckets · 1024 MiB enforced storage',
      kind: 'Hard count & streamed byte limit',
    },
    {
      key: 'postgresql',
      title: 'PostgreSQL Database',
      quota: '2 databases · 512 MiB reserved storage · 256 MiB RAM · 500m CPU',
      kind: 'Reserved allocation per workspace',
    },
    {
      key: 'appAuth',
      title: 'Authentication',
      quota: '1 instance · 256 MiB RAM · 250m CPU',
      kind: 'Plan entitlement (100 users / 3 clients service default)',
    },
    {
      key: 'staticHosting',
      title: 'Static Website Hosting',
      quota: '3 websites · 450 MiB storage',
      kind: 'Hard count & bundle size limit',
    },
    {
      key: 'containerHosting',
      title: 'Container Hosting',
      quota: '1 application · 256 MiB RAM · 250m CPU',
      kind: 'Trusted fixture builds & allowlisted images only',
    },
  ],
} as const;

export const FEATURE_GATE_LABELS: Record<string, { label: string; description: string }> = {
  publicRegistration: {
    label: 'Public Self-Signup',
    description: 'Open registration without an email-bound beta invitation.',
  },
  objectStorage: {
    label: 'Object Storage',
    description: 'Multi-tenant S3 buckets via control-plane API.',
  },
  postgresql: {
    label: 'PostgreSQL Database',
    description: 'Isolated customer PostgreSQL databases & backups.',
  },
  appAuth: {
    label: 'Authentication',
    description: 'Dedicated OIDC instances, clients, and user management.',
  },
  staticHosting: {
    label: 'Static Hosting',
    description: 'ZIP bundle deployments with subdomain routing & rollback.',
  },
  containerHosting: {
    label: 'Container Hosting',
    description: 'Trusted-image container execution (Local Preview runtime).',
  },
  trustedBuilds: {
    label: 'Trusted Fixture Builds',
    description: 'Approved static-nginx-alpine builds into local OCI registry.',
  },
  arbitraryBuilds: {
    label: 'Arbitrary Customer Dockerfiles',
    description: 'Disabled until dedicated Linux build isolation is verified.',
  },
  directS3Writes: {
    label: 'Direct S3 Client Writes',
    description: 'Disabled; object writes route through API quota enforcement.',
  },
  paidPlans: {
    label: 'Paid Plans (Developer Plus)',
    description: 'Disabled during Local Preview.',
  },
  paymentCollection: {
    label: 'Payment Collection',
    description: 'Disabled; no real charges or invoices are issued.',
  },
};
