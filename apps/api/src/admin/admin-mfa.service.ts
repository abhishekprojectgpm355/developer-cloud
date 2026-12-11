import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { BadRequestException, HttpException, HttpStatus, Injectable, Optional } from '@nestjs/common';
import { decryptCustomerPassword, encryptCustomerPassword } from '@cloud/provisioning';
import { DatabaseService } from '../database/database.service';
import { ValkeyService } from '../valkey/valkey.service';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function encodeBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return out;
}

export function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

export function generateTotpCode(secretBase32: string, timeMs = Date.now()): string {
  const counter = Math.floor(timeMs / 1000 / 30);
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter >>> 0, 4);

  const key = decodeBase32(secretBase32);
  const hmac = createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1]! & 0x0f;
  const code =
    ((hmac[offset]! & 0x7f) << 24) |
    ((hmac[offset + 1]! & 0xff) << 16) |
    ((hmac[offset + 2]! & 0xff) << 8) |
    (hmac[offset + 3]! & 0xff);
  return String(code % 1_000_000).padStart(6, '0');
}

export function verifyTotpCode(secretBase32: string, code: string, timeMs = Date.now()): boolean {
  return matchedTotpCounter(secretBase32, code, timeMs) !== null;
}

function matchedTotpCounter(secretBase32: string, code: string, timeMs: number): number | null {
  const clean = code.trim();
  if (!/^\d{6}$/.test(clean)) return null;
  for (const delta of [-30_000, 0, 30_000]) {
    const expected = generateTotpCode(secretBase32, timeMs + delta);
    if (timingSafeEqual(Buffer.from(clean), Buffer.from(expected))) {
      return Math.floor((timeMs + delta) / 30_000);
    }
  }
  return null;
}

function hashRecoveryCode(code: string): string {
  return createHash('sha256').update(code.trim().toUpperCase(), 'utf8').digest('hex');
}

@Injectable()
export class AdminMfaService {
  constructor(
    private readonly databaseService: DatabaseService,
    @Optional() private readonly valkeyService?: ValkeyService,
  ) {}

  async enrollMfa(userId: string, email: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const secretBase32 = encodeBase32(randomBytes(20));
    const recoveryCodes = Array.from({ length: 8 }, () =>
      randomBytes(5).toString('hex').toUpperCase(),
    );
    const encrypted = encryptCustomerPassword(secretBase32);

    const enrolled = await prisma.platformAdminMember.updateMany({
      where: { userId, isActive: true, mfaEnabled: false, mfaEnrolledAt: null },
      data: {
        mfaSecretEncrypted: JSON.stringify(encrypted),
        mfaRecoveryCodeHashes: recoveryCodes.map(hashRecoveryCode),
        mfaEnabled: false,
      },
    });
    if (enrolled.count !== 1) throw new BadRequestException('MFA is already enrolled or the administrator is inactive.');

    const issuer = 'DeveloperCloud';
    const otpauthUri = `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(email)}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

    return {
      otpauthUri,
      secretBase32,
      recoveryCodes,
      warning: 'Save these recovery codes now; they are one-way hashed and will not be shown again.',
    };
  }

  async verifyAndActivateMfa(userId: string, codeOrRecovery: string, sessionId?: string) {
    if (this.valkeyService) {
      const attempts = await this.valkeyService.increment(`admin:mfa:fail:${userId}`, 300);
      if (attempts > 5) {
        throw new HttpException('Too many failed MFA attempts. Try again in 5 minutes.', HttpStatus.TOO_MANY_REQUESTS);
      }
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const member = await prisma.platformAdminMember.findUnique({ where: { userId } });
    if (!member || !member.mfaSecretEncrypted) {
      throw new BadRequestException('MFA enrollment has not been initiated.');
    }

    const secretBase32 = decryptCustomerPassword(JSON.parse(member.mfaSecretEncrypted));
    const trimmed = codeOrRecovery.trim();

    const counter = matchedTotpCounter(secretBase32, trimmed, Date.now());
    if (counter !== null) {
      if (this.valkeyService) {
        const usedKey = `admin:mfa:used:${userId}:${counter}`;
        if (!await this.valkeyService.setIfAbsent(usedKey, '1', 90)) {
          throw new BadRequestException('TOTP code already used (replay rejected).');
        }
      }
      const updated = await prisma.platformAdminMember.updateMany({
        where: { userId, isActive: true, mfaSecretEncrypted: member.mfaSecretEncrypted },
        data: {
          mfaEnabled: true,
          mfaEnrolledAt: member.mfaEnrolledAt ?? new Date(),
          mfaVerifiedAt: new Date(),
        },
      });
      if (updated.count !== 1) throw new BadRequestException('MFA enrollment changed. Try again.');
      await this.recordSessionVerification(userId, sessionId);
      return { mfaEnabled: true, method: 'TOTP' };
    }

    const candidateHash = hashRecoveryCode(trimmed);
    const idx = member.mfaRecoveryCodeHashes.indexOf(candidateHash);
    if (idx !== -1) {
      const remaining = member.mfaRecoveryCodeHashes.filter((_, i) => i !== idx);
      const updated = await prisma.platformAdminMember.updateMany({
        where: {
          userId, isActive: true, mfaSecretEncrypted: member.mfaSecretEncrypted,
          mfaRecoveryCodeHashes: { equals: member.mfaRecoveryCodeHashes },
        },
        data: {
          mfaEnabled: true,
          mfaEnrolledAt: member.mfaEnrolledAt ?? new Date(),
          mfaVerifiedAt: new Date(),
          mfaRecoveryCodeHashes: remaining,
        },
      });
      if (updated.count !== 1) throw new BadRequestException('Recovery code is no longer valid.');
      await this.recordSessionVerification(userId, sessionId);
      return { mfaEnabled: true, method: 'RECOVERY_CODE', remainingRecoveryCodes: remaining.length };
    }

    throw new BadRequestException('Invalid TOTP or recovery code.');
  }

  private async recordSessionVerification(userId: string, sessionId?: string) {
    if (!this.valkeyService) return;
    if (sessionId) await this.valkeyService.set(`admin:mfa:session:${sessionId}`, userId, 12 * 3600);
    await this.valkeyService.del(`admin:mfa:fail:${userId}`);
  }

  async regenerateRecoveryCodes(userId: string) {
    const prisma = await this.databaseService.getVerifiedClient();
    const member = await prisma.platformAdminMember.findUnique({ where: { userId } });
    if (!member || !member.mfaEnabled) {
      throw new BadRequestException('MFA must be enabled before regenerating recovery codes.');
    }
    const recoveryCodes = Array.from({ length: 8 }, () =>
      randomBytes(5).toString('hex').toUpperCase(),
    );
    await prisma.platformAdminMember.update({
      where: { userId },
      data: { mfaRecoveryCodeHashes: recoveryCodes.map(hashRecoveryCode) },
    });
    return {
      recoveryCodes,
      warning: 'Previous recovery codes are invalidated. Save these new codes now.',
    };
  }
}
