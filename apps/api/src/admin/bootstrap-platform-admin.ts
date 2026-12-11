import { createDatabaseClient, loadRuntimeDatabaseConfig } from '@cloud/database';

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx >= 0 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return undefined;
}

async function main() {
  const email = getArg('--email')?.trim().toLowerCase();
  const reason = getArg('--reason')?.trim() || 'Initial operator bootstrap via CLI';

  if (!email) {
    console.error('Usage: pnpm --filter @cloud/api admin:bootstrap -- --email <verified-user-email> [--reason "..."]');
    process.exit(1);
  }

  const client = createDatabaseClient(loadRuntimeDatabaseConfig());
  try {
    await client.verifyRuntimeIdentity();
    const prisma = await client.getVerifiedClient();

    const user = await prisma.user.findUnique({
      where: { email },
      select: { id: true, email: true, name: true, emailVerified: true },
    });

    if (!user) {
      console.error(`User not found for email: ${email}`);
      process.exit(1);
    }

    if (!user.emailVerified) {
      console.error(`User ${email} is not email-verified. Refusing bootstrap.`);
      process.exit(1);
    }

    const member = await prisma.$transaction(async (tx) => {
      const upserted = await tx.platformAdminMember.upsert({
        where: { userId: user.id },
        update: {
          role: 'PLATFORM_OWNER',
          isActive: true,
          note: reason,
        },
        create: {
          userId: user.id,
          role: 'PLATFORM_OWNER',
          isActive: true,
          grantedByUserId: user.id,
          note: reason,
        },
      });

      await tx.platformAdminAuditEvent.create({
        data: {
          actorUserId: user.id,
          actorRole: 'PLATFORM_OWNER',
          action: 'platform_admin.bootstrapped',
          targetType: 'platform_admin_member',
          targetId: upserted.id,
          reason,
          outcome: 'SUCCEEDED',
          metadata: {
            email: user.email,
            role: 'PLATFORM_OWNER',
          },
        },
      });

      return upserted;
    });

    console.log(
      JSON.stringify({
        bootstrapped: true,
        memberId: member.id,
        userId: user.id,
        email: user.email,
        role: member.role,
      }),
    );
  } finally {
    await client.close();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
