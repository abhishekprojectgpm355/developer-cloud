import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  Optional,
  SetMetadata,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AuthenticatedRequest } from '../auth/auth.guard';
import { DatabaseService } from '../database/database.service';
import { ValkeyService } from '../valkey/valkey.service';

export type PlatformAdminRoleType =
  | 'PLATFORM_OWNER'
  | 'PLATFORM_ADMIN'
  | 'PLATFORM_OPERATOR'
  | 'PLATFORM_AUDITOR';

export const PLATFORM_ROLES_KEY = 'platform_admin_roles';
const ADMIN_MFA_SETUP_KEY = 'platform_admin_mfa_setup';
export const AdminMfaSetup = () => SetMetadata(ADMIN_MFA_SETUP_KEY, true);

export const PlatformRoles = (...roles: PlatformAdminRoleType[]) =>
  SetMetadata(PLATFORM_ROLES_KEY, roles);

export interface PlatformAdminRequest extends AuthenticatedRequest {
  platformAdmin?: {
    id: string;
    userId: string;
    role: PlatformAdminRoleType;
    mfaRequired: boolean;
    mfaEnabled: boolean;
    mfaVerified: boolean;
  };
}

@Injectable()
export class PlatformAdminGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly databaseService: DatabaseService,
    @Optional() private readonly valkeyService?: ValkeyService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<PlatformAdminRequest>();
    const userId = req.authSession?.user?.id;
    if (!userId) {
      throw new UnauthorizedException('Authentication required.');
    }
    if (req.authSession?.principalType === 'API_KEY') {
      throw new ForbiddenException('Platform administration requires a browser session.');
    }

    const prisma = await this.databaseService.getVerifiedClient();
    const member = await prisma.platformAdminMember.findUnique({
      where: { userId },
      select: { id: true, userId: true, role: true, isActive: true, mfaEnabled: true },
    });

    if (!member || !member.isActive) {
      throw new ForbiddenException('Platform administrator access required.');
    }

    const mfaEnforced =
      process.env.ADMIN_MFA_ENFORCED === 'true' ||
      process.env.PLATFORM_RELEASE_MODE === 'production';
    const isMfaSetup = this.reflector.getAllAndOverride<boolean>(ADMIN_MFA_SETUP_KEY, [context.getHandler()]) === true;
    const mfaRequired = mfaEnforced || member.mfaEnabled;
    let mfaVerified = false;
    if (mfaRequired) {
      const sessionId = req.authSession?.session?.id;
      const verifiedUid = sessionId
        ? await this.valkeyService?.get(`admin:mfa:session:${sessionId}`).catch(() => null)
        : null;
      mfaVerified = verifiedUid === userId && member.mfaEnabled;
      if (!mfaVerified && !isMfaSetup) {
        throw new ForbiddenException('Session-bound administrator MFA verification is required for this operation.');
      }
    }

    const requiredRoles = this.reflector.getAllAndOverride<PlatformAdminRoleType[] | undefined>(
      PLATFORM_ROLES_KEY,
      [context.getHandler(), context.getClass()],
    );

    if (requiredRoles && requiredRoles.length > 0) {
      if (!requiredRoles.includes(member.role as PlatformAdminRoleType)) {
        throw new ForbiddenException(
          `Platform role ${member.role} is not authorized for this operation.`,
        );
      }
    }

    req.platformAdmin = {
      id: member.id,
      userId: member.userId,
      role: member.role as PlatformAdminRoleType,
      mfaRequired,
      mfaEnabled: member.mfaEnabled,
      mfaVerified,
    };

    return true;
  }
}
