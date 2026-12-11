import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { ServiceUnavailableException } from '@nestjs/common';

export interface DestinationStatus {
  destinationType: 'LOCAL_AUTHORIZED' | 'RESTIC_OFFSITE';
  available: boolean;
  sameHostOnly: boolean;
  freeBytes: number | null;
  safetyHeadroomBytes: number;
  reason?: string;
}

export interface StoredBackupArtifact {
  destinationPath: string;
  sizeBytes: number;
  checksumSha256: string;
  encrypted: boolean;
  encryptionKeyId: string | null;
}

export interface BackupDestinationAdapter {
  readonly destinationType: 'LOCAL_AUTHORIZED' | 'RESTIC_OFFSITE';
  checkAvailability(): Promise<DestinationStatus>;
  uploadArtifact(
    relativeKey: string,
    plaintext: Buffer,
    options?: { encrypt?: boolean; keyId?: string },
  ): Promise<StoredBackupArtifact>;
  retrieveArtifact(
    relativeKey: string,
    options?: { encrypted?: boolean; keyId?: string },
  ): Promise<Buffer>;
  verifyArtifactChecksum(relativeKey: string, expectedSha256: string): Promise<boolean>;
  deleteArtifact(relativeKey: string): Promise<void>;
}

const SAFETY_HEADROOM_BYTES = 1024 * 1024 * 1024; // 1 GiB minimum free headroom

function deriveBackupKey(keyId: string): Buffer {
  const raw =
    process.env.PLATFORM_BACKUP_ENCRYPTION_KEY?.trim() ||
    (process.env.PLATFORM_RELEASE_MODE === 'production'
      ? ''
      : `devcloud-local-backup-key:${keyId}`);
  if (!raw) {
    throw new ServiceUnavailableException(
      'PLATFORM_BACKUP_ENCRYPTION_KEY is required in production mode.',
    );
  }
  return createHash('sha256').update(raw).digest();
}

export class LocalAuthorizedBackupDestination implements BackupDestinationAdapter {
  readonly destinationType = 'LOCAL_AUTHORIZED' as const;
  private readonly baseDir: string;

  constructor(baseDir?: string) {
    this.baseDir = path.resolve(
      baseDir || process.env.PLATFORM_BACKUP_DIR?.trim() || path.resolve(process.cwd(), '.backups'),
    );
  }

  private resolveSafePath(relativeKey: string): string {
    const cleaned = relativeKey.replace(/^[/\\]+/, '');
    const full = path.resolve(this.baseDir, cleaned);
    if (!full.startsWith(this.baseDir + path.sep) && full !== this.baseDir) {
      throw new ServiceUnavailableException('Invalid backup artifact key path.');
    }
    return full;
  }

  async checkAvailability(): Promise<DestinationStatus> {
    try {
      await fs.mkdir(this.baseDir, { recursive: true });
      const stats = await fs.statfs(this.baseDir);
      const freeBytes = Number(stats.bfree) * Number(stats.bsize);
      return {
        destinationType: this.destinationType,
        available: freeBytes > SAFETY_HEADROOM_BYTES,
        sameHostOnly: true,
        freeBytes,
        safetyHeadroomBytes: SAFETY_HEADROOM_BYTES,
        reason:
          freeBytes > SAFETY_HEADROOM_BYTES
            ? 'Authorized local destination ready (same-host only; not offsite DR).'
            : 'Insufficient filesystem headroom (< 1 GiB free).',
      };
    } catch (err) {
      return {
        destinationType: this.destinationType,
        available: false,
        sameHostOnly: true,
        freeBytes: null,
        safetyHeadroomBytes: SAFETY_HEADROOM_BYTES,
        reason: err instanceof Error ? err.message : 'Destination unavailable',
      };
    }
  }

  async uploadArtifact(
    relativeKey: string,
    plaintext: Buffer,
    options?: { encrypt?: boolean; keyId?: string },
  ): Promise<StoredBackupArtifact> {
    const status = await this.checkAvailability();
    if (!status.available || (status.freeBytes !== null && status.freeBytes - plaintext.length < SAFETY_HEADROOM_BYTES)) {
      throw new ServiceUnavailableException(
        status.reason || 'Backup destination lacks safe capacity headroom.',
      );
    }

    const encrypt = options?.encrypt !== false;
    const keyId = options?.keyId || 'local-backup-key-v1';
    let payload: Buffer = plaintext;
    if (encrypt) {
      const key = deriveBackupKey(keyId);
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', key, iv);
      const enc = Buffer.concat([cipher.update(plaintext), cipher.final()]);
      const tag = cipher.getAuthTag();
      payload = Buffer.concat([Buffer.from('DCBK1', 'ascii'), iv, tag, enc]);
    }

    const checksumSha256 = createHash('sha256').update(payload).digest('hex');
    const targetPath = this.resolveSafePath(relativeKey);
    await fs.mkdir(path.dirname(targetPath), { recursive: true });
    const tmpPath = `${targetPath}.tmp`;
    await fs.writeFile(tmpPath, payload);
    await fs.rename(tmpPath, targetPath);

    return {
      destinationPath: targetPath,
      sizeBytes: payload.length,
      checksumSha256,
      encrypted: encrypt,
      encryptionKeyId: encrypt ? keyId : null,
    };
  }

  async retrieveArtifact(
    relativeKey: string,
    options?: { encrypted?: boolean; keyId?: string },
  ): Promise<Buffer> {
    const targetPath = this.resolveSafePath(relativeKey);
    const raw = await fs.readFile(targetPath);
    if (!options?.encrypted) return raw;

    const magic = raw.subarray(0, 5).toString('ascii');
    if (magic !== 'DCBK1' || raw.length < 33) {
      throw new ServiceUnavailableException('Corrupted or unrecognized encrypted backup header.');
    }
    const iv = raw.subarray(5, 17);
    const tag = raw.subarray(17, 33);
    const ciphertext = raw.subarray(33);
    const key = deriveBackupKey(options.keyId || 'local-backup-key-v1');
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  }

  async verifyArtifactChecksum(relativeKey: string, expectedSha256: string): Promise<boolean> {
    const targetPath = this.resolveSafePath(relativeKey);
    const raw = await fs.readFile(targetPath);
    const actual = createHash('sha256').update(raw).digest('hex');
    return actual === expectedSha256;
  }

  async deleteArtifact(relativeKey: string): Promise<void> {
    const targetPath = this.resolveSafePath(relativeKey);
    await fs.unlink(targetPath).catch(() => {});
  }
}

export class ResticOffsiteBackupDestination implements BackupDestinationAdapter {
  readonly destinationType = 'RESTIC_OFFSITE' as const;

  async checkAvailability(): Promise<DestinationStatus> {
    const repo = process.env.RESTIC_REPOSITORY?.trim();
    return {
      destinationType: this.destinationType,
      available: Boolean(repo),
      sameHostOnly: false,
      freeBytes: null,
      safetyHeadroomBytes: SAFETY_HEADROOM_BYTES,
      reason: repo
        ? 'Restic offsite repository configured.'
        : 'Offsite restic repository not configured (RESTIC_REPOSITORY unset).',
    };
  }

  async uploadArtifact(): Promise<StoredBackupArtifact> {
    throw new ServiceUnavailableException(
      'Offsite restic backup execution requires Linux host restic CLI and external repository configuration.',
    );
  }

  async retrieveArtifact(): Promise<Buffer> {
    throw new ServiceUnavailableException('Offsite restic retrieval not configured locally.');
  }

  async verifyArtifactChecksum(): Promise<boolean> {
    return false;
  }

  async deleteArtifact(): Promise<void> {}
}
