import { defineConfig } from 'prisma/config';

const OFFLINE_PLACEHOLDER_URL =
  'postgresql://offline_placeholder_do_not_use:invalid@127.0.0.1:1/invalid?schema=cloud';

const migrationUrl = process.env.PRISMA_MIGRATION_DATABASE_URL;

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url:
      migrationUrl && migrationUrl.trim().length > 0
        ? migrationUrl
        : OFFLINE_PLACEHOLDER_URL,
  },
});
