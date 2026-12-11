import {
  CreateBucketCommand,
  DeleteBucketCommand,
  HeadBucketCommand,
  ListObjectsV2Command,
  S3Client,
} from '@aws-sdk/client-s3';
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

export interface SeaweedFsConfig {
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export function loadSeaweedFsConfigFromEnv(): SeaweedFsConfig {
  const endpoint = process.env.SEAWEEDFS_S3_ENDPOINT?.trim() || '';
  const region = process.env.SEAWEEDFS_S3_REGION?.trim() || 'us-east-1';
  const accessKeyId = process.env.SEAWEEDFS_S3_ACCESS_KEY?.trim() || '';
  const secretAccessKey = process.env.SEAWEEDFS_S3_SECRET_KEY?.trim() || '';

  if (!endpoint || !accessKeyId || !secretAccessKey) {
    throw new ProvisioningError(
      'SEAWEEDFS_CONFIG_INVALID',
      'SeaweedFS S3 configuration (SEAWEEDFS_S3_ENDPOINT, SEAWEEDFS_S3_ACCESS_KEY, SEAWEEDFS_S3_SECRET_KEY) is required',
      false,
    );
  }

  return { endpoint, region, accessKeyId, secretAccessKey };
}

export function createSeaweedS3Client(config?: SeaweedFsConfig): S3Client {
  const cfg = config ?? loadSeaweedFsConfigFromEnv();
  return new S3Client({
    endpoint: cfg.endpoint,
    region: cfg.region,
    forcePathStyle: true,
    credentials: {
      accessKeyId: cfg.accessKeyId,
      secretAccessKey: cfg.secretAccessKey,
    },
  });
}

export function derivePhysicalBucketName(resourceId: string): string {
  const sanitized = resourceId.toLowerCase().replace(/[^a-z0-9-]/g, '');
  if (!sanitized) {
    throw new ProvisioningError('INVALID_RESOURCE_ID', 'Cannot derive physical bucket name', false);
  }
  return `dc-${sanitized}`.slice(0, 63);
}

function isNotFoundS3Error(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } };
  return (
    e.$metadata?.httpStatusCode === 404 ||
    e.name === 'NotFound' ||
    e.name === 'NoSuchBucket' ||
    e.Code === 'NoSuchBucket'
  );
}

export class SeaweedFsProviderAdapter implements ResourceProviderAdapter {
  readonly providerKey = 'SEAWEEDFS';
  readonly displayName = 'SeaweedFS S3 Storage';
  readonly isSimulation = false;
  readonly supportedTypes: readonly ProvisionableResourceType[] = ['OBJECT_STORAGE'];
  readonly capabilities = [
    'bucket.create',
    'bucket.head',
    'bucket.delete',
    'object.list',
    'object.put',
    'object.get',
    'object.delete',
  ] as const;

  constructor(private readonly clientFactory: () => S3Client = createSeaweedS3Client) {}

  private async bucketExists(client: S3Client, bucket: string): Promise<boolean> {
    try {
      await client.send(new HeadBucketCommand({ Bucket: bucket }));
      return true;
    } catch (err) {
      if (isNotFoundS3Error(err)) {
        return false;
      }
      throw err;
    }
  }

  async inspectBucket(physicalBucket: string): Promise<{ exists: boolean; hasObjects: boolean }> {
    const client = this.clientFactory();
    const exists = await this.bucketExists(client, physicalBucket);
    if (!exists) {
      return { exists: false, hasObjects: false };
    }
    const list = await client.send(
      new ListObjectsV2Command({ Bucket: physicalBucket, MaxKeys: 1 }),
    );
    return {
      exists: true,
      hasObjects: (list.Contents?.length ?? 0) > 0,
    };
  }

  async provision(input: ProvisionInput): Promise<ProvisionResult> {
    if (input.type !== 'OBJECT_STORAGE') {
      throw new ProvisioningError(
        'UNSUPPORTED_RESOURCE_TYPE',
        `SeaweedFsProviderAdapter does not support ${input.type}`,
        false,
      );
    }

    const cfg = loadSeaweedFsConfigFromEnv();
    const client = this.clientFactory();
    const physicalBucket = derivePhysicalBucketName(input.resourceId);

    const alreadyExists = await this.bucketExists(client, physicalBucket);
    if (!alreadyExists) {
      try {
        await client.send(new CreateBucketCommand({ Bucket: physicalBucket }));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (!msg.includes('BucketAlreadyOwnedByYou') && !msg.includes('BucketAlreadyExists')) {
          throw new ProvisioningError(
            'SEAWEEDFS_BUCKET_CREATE_FAILED',
            `Failed to create SeaweedFS bucket`,
            true,
          );
        }
      }
    }

    const confirmed = await this.bucketExists(client, physicalBucket);
    if (!confirmed) {
      throw new ProvisioningError(
        'SEAWEEDFS_BUCKET_VERIFY_FAILED',
        `Bucket ${physicalBucket} could not be verified after creation`,
        true,
      );
    }

    return {
      provider: this.providerKey,
      isSimulation: false,
      providerRef: physicalBucket,
      metadata: {
        providerMode: this.providerKey,
        physicalBucket,
        region: cfg.region,
        accessMode: 'PRIVATE',
        capabilities: [...this.capabilities],
        storageLimitMb: input.spec.storageMb ?? 256,
        provisionedAt: new Date().toISOString(),
      },
    };
  }

  async deprovision(input: DeprovisionInput): Promise<DeprovisionResult> {
    const client = this.clientFactory();
    const physicalBucket = input.providerRef || derivePhysicalBucketName(input.resourceId);

    const inspection = await this.inspectBucket(physicalBucket);
    if (!inspection.exists) {
      return {
        confirmedDeleted: true,
        metadata: {
          providerMode: this.providerKey,
          deprovisionedRef: physicalBucket,
          confirmedAt: new Date().toISOString(),
        },
      };
    }

    if (inspection.hasObjects) {
      throw new ProvisioningError(
        'BUCKET_NOT_EMPTY',
        'Cannot delete non-empty bucket. Delete all objects before deleting the bucket.',
        false,
      );
    }

    await client.send(new DeleteBucketCommand({ Bucket: physicalBucket }));

    const stillExists = await this.bucketExists(client, physicalBucket);
    if (stillExists) {
      throw new ProvisioningError(
        'SEAWEEDFS_BUCKET_DELETE_UNCONFIRMED',
        `Bucket ${physicalBucket} still exists after DeleteBucket`,
        true,
      );
    }

    return {
      confirmedDeleted: true,
      metadata: {
        providerMode: this.providerKey,
        deprovisionedRef: physicalBucket,
        confirmedAt: new Date().toISOString(),
      },
    };
  }

  async reconcile(input: ReconcileInput): Promise<ReconcileResult> {
    const client = this.clientFactory();
    const physicalBucket = input.providerRef || derivePhysicalBucketName(input.resourceId);
    try {
      const exists = await this.bucketExists(client, physicalBucket);
      return {
        observedState: exists ? 'READY' : 'ABSENT',
        metadata: {
          providerMode: this.providerKey,
          physicalBucket,
          reconciledAt: new Date().toISOString(),
        },
      };
    } catch {
      return { observedState: 'UNKNOWN' };
    }
  }
}
