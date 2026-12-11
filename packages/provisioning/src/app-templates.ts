import type { ProvisionableResourceType } from './types';
import type { ZipEntryInput } from './zip-builder';

export type BuiltInTemplateSlug =
  | 'portfolio-website'
  | 'react-application'
  | 'student-project'
  | 'full-stack-application'
  | 'rest-api'
  | 'ecommerce-starter';

export interface TemplateResourceSlot {
  slotKey: string;
  label: string;
  resourceType: ProvisionableResourceType;
  required: boolean;
  defaultSpec?: Record<string, unknown>;
}

export interface BuiltInTemplateDefinition {
  slug: BuiltInTemplateSlug;
  version: string;
  name: string;
  stack: string;
  description: string;
  backendHostingMode: 'NONE' | 'LOCAL_ONLY' | 'TRUSTED_CONTAINER_ONLY';
  frontendDeploySupported: boolean;
  resourceSlots: TemplateResourceSlot[];
  limitations: string[];
  pinnedDependencies: Record<string, string>;
}

export const BUILT_IN_APP_TEMPLATES: readonly BuiltInTemplateDefinition[] = [
  {
    slug: 'portfolio-website',
    version: '1.0.0',
    name: 'Portfolio Website',
    stack: 'React + Vite',
    description: 'Clean responsive personal portfolio and project showcase hosted on Static Hosting.',
    backendHostingMode: 'NONE',
    frontendDeploySupported: true,
    resourceSlots: [
      { slotKey: 'frontend', label: 'Static Hosting Site', resourceType: 'STATIC_SITE', required: true },
    ],
    limitations: ['Static frontend only; no backend server or database provisioned.'],
    pinnedDependencies: { react: '19.1.0', 'react-dom': '19.1.0', vite: '6.2.0', '@vitejs/plugin-react': '4.3.4' },
  },
  {
    slug: 'react-application',
    version: '1.0.0',
    name: 'React Application',
    stack: 'React + Vite + App Auth',
    description: 'Single-page React application integrated with OIDC PKCE authentication.',
    backendHostingMode: 'NONE',
    frontendDeploySupported: true,
    resourceSlots: [
      { slotKey: 'auth', label: 'Application Auth (OIDC)', resourceType: 'APP_AUTH', required: true },
      { slotKey: 'frontend', label: 'Static Hosting Site', resourceType: 'STATIC_SITE', required: true },
    ],
    limitations: ['Browser PKCE client only; keep confidential tokens on a backend if added later.'],
    pinnedDependencies: { react: '19.1.0', 'react-dom': '19.1.0', vite: '6.2.0', '@vitejs/plugin-react': '4.3.4' },
  },
  {
    slug: 'student-project',
    version: '1.0.0',
    name: 'Student Project',
    stack: 'React + Node.js + PostgreSQL + Storage',
    description: 'Academic project starter with PostgreSQL persistence, Object Storage, and Static Hosting.',
    backendHostingMode: 'LOCAL_ONLY',
    frontendDeploySupported: true,
    resourceSlots: [
      { slotKey: 'database', label: 'PostgreSQL Database', resourceType: 'POSTGRESQL', required: true, defaultSpec: { storageMb: 256 } },
      { slotKey: 'storage', label: 'Object Storage Bucket', resourceType: 'OBJECT_STORAGE', required: true, defaultSpec: { storageMb: 256 } },
      { slotKey: 'frontend', label: 'Static Hosting Site', resourceType: 'STATIC_SITE', required: true },
    ],
    limitations: [
      'Backend runs locally (LOCAL_ONLY) via Node.js; arbitrary customer backend builds are disabled.',
      'Requires available PostgreSQL RAM capacity unless attaching an existing database.',
    ],
    pinnedDependencies: { react: '19.1.0', 'react-dom': '19.1.0', vite: '6.2.0', express: '4.21.2', pg: '8.14.1' },
  },
  {
    slug: 'full-stack-application',
    version: '1.0.0',
    name: 'Full Stack Application',
    stack: 'React + Express + PostgreSQL + Storage + Auth',
    description: 'Complete web application combining PostgreSQL, Object Storage, Authentication (OIDC), and Static Hosting.',
    backendHostingMode: 'LOCAL_ONLY',
    frontendDeploySupported: true,
    resourceSlots: [
      { slotKey: 'database', label: 'PostgreSQL Database', resourceType: 'POSTGRESQL', required: true, defaultSpec: { storageMb: 256 } },
      { slotKey: 'storage', label: 'Object Storage Bucket', resourceType: 'OBJECT_STORAGE', required: true, defaultSpec: { storageMb: 256 } },
      { slotKey: 'auth', label: 'Application Auth (OIDC)', resourceType: 'APP_AUTH', required: true },
      { slotKey: 'frontend', label: 'Static Hosting Site', resourceType: 'STATIC_SITE', required: true },
    ],
    limitations: [
      'Express backend runs locally (LOCAL_ONLY); frontend deploys to Static Hosting.',
      'Requires available PostgreSQL RAM capacity unless attaching an existing database.',
    ],
    pinnedDependencies: { react: '19.1.0', 'react-dom': '19.1.0', vite: '6.2.0', express: '4.21.2', pg: '8.14.1' },
  },
  {
    slug: 'rest-api',
    version: '1.0.0',
    name: 'REST API',
    stack: 'Node.js + Express + PostgreSQL',
    description: 'RESTful backend API starter with PostgreSQL schema initialization and health endpoints.',
    backendHostingMode: 'TRUSTED_CONTAINER_ONLY',
    frontendDeploySupported: false,
    resourceSlots: [
      { slotKey: 'database', label: 'PostgreSQL Database', resourceType: 'POSTGRESQL', required: true, defaultSpec: { storageMb: 256 } },
      { slotKey: 'container', label: 'Container App (Optional)', resourceType: 'CONTAINER_APP', required: false },
    ],
    limitations: [
      'Container hosting only permits platform-approved trusted images; custom source code runs locally.',
      'Requires available PostgreSQL RAM capacity unless attaching an existing database.',
    ],
    pinnedDependencies: { express: '4.21.2', pg: '8.14.1' },
  },
  {
    slug: 'ecommerce-starter',
    version: '1.0.0',
    name: 'E-commerce Starter',
    stack: 'React + Express + PostgreSQL + Storage + Auth',
    description: 'Product catalog starter with categories, media storage, and user sign-in (catalog only).',
    backendHostingMode: 'LOCAL_ONLY',
    frontendDeploySupported: true,
    resourceSlots: [
      { slotKey: 'database', label: 'PostgreSQL Database', resourceType: 'POSTGRESQL', required: true, defaultSpec: { storageMb: 256 } },
      { slotKey: 'storage', label: 'Object Storage Bucket', resourceType: 'OBJECT_STORAGE', required: true, defaultSpec: { storageMb: 256 } },
      { slotKey: 'auth', label: 'Application Auth (OIDC)', resourceType: 'APP_AUTH', required: true },
      { slotKey: 'frontend', label: 'Static Hosting Site', resourceType: 'STATIC_SITE', required: true },
    ],
    limitations: [
      'Product catalog only — no payment gateway or checkout billing is included.',
      'Express backend runs locally (LOCAL_ONLY).',
    ],
    pinnedDependencies: { react: '19.1.0', 'react-dom': '19.1.0', vite: '6.2.0', express: '4.21.2', pg: '8.14.1' },
  },
] as const;

export function getBuiltInTemplate(slug: string): BuiltInTemplateDefinition | undefined {
  return BUILT_IN_APP_TEMPLATES.find((t) => t.slug === slug);
}

export interface StarterGenerationContext {
  appName: string;
  appSlug: string;
  workspaceId: string;
  apiBaseUrl: string;
  database?: { host: string; port: number; physicalDatabase: string | null; username: string | null };
  storage?: { bucketId: string; bucketName: string };
  auth?: { issuerUrl: string; clientId: string };
  staticSite?: { url: string | null; subdomain: string | null };
}

function sanitizeDisplayString(raw: string): string {
  return raw.replace(/[<>"'`\\${}]/g, '').trim().slice(0, 64) || 'Developer Cloud App';
}

export function generateTemplateStarterFiles(
  slug: BuiltInTemplateSlug,
  ctx: StarterGenerationContext,
): ZipEntryInput[] {
  const tpl = getBuiltInTemplate(slug)!;
  const safeName = sanitizeDisplayString(ctx.appName);
  const safeSlug = ctx.appSlug.replace(/[^a-z0-9-]/g, '-').slice(0, 48) || 'app';

  const hasFrontend = tpl.frontendDeploySupported;
  const hasBackend = tpl.backendHostingMode !== 'NONE';
  const hasDb = tpl.resourceSlots.some((s) => s.resourceType === 'POSTGRESQL');
  const hasStorage = tpl.resourceSlots.some((s) => s.resourceType === 'OBJECT_STORAGE');
  const hasAuth = tpl.resourceSlots.some((s) => s.resourceType === 'APP_AUTH');

  const envLines: string[] = [
    `# ${safeName} (${tpl.name} v${tpl.version})`,
    `# Replace <PLACEHOLDER> values using one-time credential delivery in Developer Cloud.`,
    `DEVCLOUD_API_URL=${ctx.apiBaseUrl}`,
    `DEVCLOUD_WORKSPACE_ID=${ctx.workspaceId}`,
  ];
  if (hasDb) {
    const dbHost = ctx.database?.host ?? '127.0.0.1';
    const dbPort = ctx.database?.port ?? 5433;
    const dbName = ctx.database?.physicalDatabase ?? 'your_db';
    const dbUser = ctx.database?.username ?? 'your_db_user';
    envLines.push(
      `DATABASE_URL=postgresql://${dbUser}:<YOUR_DB_PASSWORD>@${dbHost}:${dbPort}/${dbName}?sslmode=disable`,
    );
  }
  if (hasStorage) {
    envLines.push(`DEVCLOUD_BUCKET_ID=${ctx.storage?.bucketId ?? '<YOUR_BUCKET_ID>'}`);
    envLines.push(`DEVCLOUD_API_KEY=<YOUR_API_KEY_FOR_SERVER_ONLY>`);
  }
  if (hasAuth) {
    envLines.push(`VITE_OIDC_ISSUER=${ctx.auth?.issuerUrl ?? 'http://127.0.0.1:8080/realms/<realm>'}`);
    envLines.push(`VITE_OIDC_CLIENT_ID=${ctx.auth?.clientId ?? 'app-web'}`);
  }
  if (hasBackend) {
    envLines.push(`PORT=4200`);
  }

  const files: ZipEntryInput[] = [
    {
      path: '.gitignore',
      content: 'node_modules/\ndist/\n.env\n.env.local\n*.log\n',
    },
    {
      path: '.env.example',
      content: `${envLines.join('\n')}\n`,
    },
    {
      path: 'LICENSE-NOTICE.md',
      content: `# Third-Party License Notice\n\nThis starter project uses pinned open-source dependencies (MIT / Apache-2.0 / BSD-3-Clause):\n${Object.entries(tpl.pinnedDependencies)
        .map(([pkg, ver]) => `- ${pkg}@${ver}`)
        .join('\n')}\n`,
    },
    {
      path: 'README.md',
      content: `# ${safeName}\n\nGenerated from Developer Cloud **${tpl.name} v${tpl.version}** (${tpl.stack}).\n\n## Setup\n\n1. Copy \`.env.example\` to \`.env\` and fill in your credentials from Developer Cloud.\n${
        hasFrontend
          ? '2. Frontend:\n   ```bash\n   cd frontend\n   npm install\n   npm run build\n   npm run dev\n   ```\n'
          : ''
      }${
        hasBackend
          ? '3. Local Backend (`LOCAL_ONLY`):\n   ```bash\n   cd backend\n   npm install\n   node index.mjs\n   ```\n'
          : ''
      }\n## Limitations\n\n${tpl.limitations.map((l) => `- ${l}`).join('\n')}\n`,
    },
  ];

  if (hasFrontend) {
    files.push(
      {
        path: 'frontend/package.json',
        content: JSON.stringify(
          {
            name: `${safeSlug}-frontend`,
            private: true,
            version: '0.1.0',
            type: 'module',
            scripts: {
              dev: 'vite',
              build: 'vite build',
              preview: 'vite preview',
            },
            dependencies: {
              react: tpl.pinnedDependencies.react ?? '19.1.0',
              'react-dom': tpl.pinnedDependencies['react-dom'] ?? '19.1.0',
            },
            devDependencies: {
              vite: tpl.pinnedDependencies.vite ?? '6.2.0',
              '@vitejs/plugin-react': tpl.pinnedDependencies['@vitejs/plugin-react'] ?? '4.3.4',
            },
          },
          null,
          2,
        ),
      },
      {
        path: 'frontend/vite.config.ts',
        content: `import { defineConfig } from 'vite';\nimport react from '@vitejs/plugin-react';\n\nexport default defineConfig({\n  plugins: [react()],\n});\n`,
      },
      {
        path: 'frontend/index.html',
        content: `<!doctype html>\n<html lang="en">\n  <head>\n    <meta charset="UTF-8" />\n    <meta name="viewport" content="width=device-width, initial-scale=1.0" />\n    <title>${safeName}</title>\n  </head>\n  <body>\n    <div id="root"></div>\n    <script type="module" src="/src/main.tsx"></script>\n  </body>\n</html>\n`,
      },
      {
        path: 'frontend/src/main.tsx',
        content: `import React from 'react';\nimport ReactDOM from 'react-dom/client';\nimport App from './App';\n\nReactDOM.createRoot(document.getElementById('root')!).render(\n  <React.StrictMode>\n    <App />\n  </React.StrictMode>,\n);\n`,
      },
      {
        path: 'frontend/src/App.tsx',
        content: `import React from 'react';\n\nexport default function App() {\n  return (\n    <main style={{ fontFamily: 'system-ui, sans-serif', maxWidth: 820, margin: '48px auto', padding: '0 20px' }}>\n      <h1>${safeName}</h1>\n      <p>Template: ${tpl.name} (v${tpl.version}) — ${tpl.stack}</p>\n      <section style={{ marginTop: 24, padding: 16, border: '1px solid #e2e8f0', borderRadius: 8 }}>\n        <h2>Connected Developer Cloud Services</h2>\n        <ul>\n          ${hasDb ? '<li>PostgreSQL Database configured via DATABASE_URL</li>' : ''}\n          ${hasStorage ? '<li>Object Storage Bucket configured via DEVCLOUD_BUCKET_ID</li>' : ''}\n          ${hasAuth ? '<li>Application Auth (OIDC PKCE) configured via VITE_OIDC_ISSUER</li>' : ''}\n          <li>Static Hosting ready for dist/ bundle</li>\n        </ul>\n      </section>\n    </main>\n  );\n}\n`,
      },
    );
  }

  if (hasBackend) {
    files.push(
      {
        path: 'backend/package.json',
        content: JSON.stringify(
          {
            name: `${safeSlug}-backend`,
            private: true,
            version: '0.1.0',
            type: 'module',
            scripts: { start: 'node index.mjs' },
            dependencies: {
              express: tpl.pinnedDependencies.express ?? '4.21.2',
              ...(hasDb ? { pg: tpl.pinnedDependencies.pg ?? '8.14.1' } : {}),
            },
          },
          null,
          2,
        ),
      },
      {
        path: 'backend/index.mjs',
        content: `import express from 'express';\n\nconst app = express();\napp.use(express.json());\n\napp.get('/health', (_req, res) => {\n  res.json({ ok: true, app: ${JSON.stringify(safeName)}, template: ${JSON.stringify(slug)} });\n});\n\nconst port = Number(process.env.PORT || 4200);\napp.listen(port, '127.0.0.1', () => {\n  console.log('${safeName} backend listening on http://127.0.0.1:' + port);\n});\n`,
      },
    );
  }

  if (hasDb) {
    files.push({
      path: 'db/init.sql',
      content: `-- Initial schema for ${safeName}\nCREATE TABLE IF NOT EXISTS app_items (\n  id SERIAL PRIMARY KEY,\n  title TEXT NOT NULL,\n  created_at TIMESTAMPTZ NOT NULL DEFAULT now()\n);\n`,
    });
  }

  return files;
}
