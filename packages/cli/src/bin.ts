#!/usr/bin/env node
import { readFile, writeFile } from 'node:fs/promises';
import * as readline from 'node:readline/promises';
import { parseArgs } from 'node:util';
import { DeveloperCloudClient, DeveloperCloudError } from '@cloud/sdk';
import { clearApiKey, loadApiKey, loadCliConfig, saveApiKey, saveCliConfig } from './config';

const CLI_VERSION = '0.1.0';

function printHelp() {
  console.log(`Developer Cloud CLI v${CLI_VERSION}

Usage: devcloud <command> [options]

Global Options:
  --json                 Output raw JSON
  --workspace <id>       Override active workspace ID
  --base-url <url>       Override API base URL (default: http://127.0.0.1:3000)
  -h, --help             Show help
  -v, --version          Show version

Auth & Context:
  login                  Authenticate interactively with a Developer API key
  logout                 Clear locally stored API key
  whoami                 Show current authenticated user & key scopes
  workspace list         List accessible workspaces
  workspace use <id>     Set default workspace ID
  projects list          List projects in workspace
  environments list <projectId>
  resources list         List workspace resources
  resources get <id>     Inspect a resource
  usage [--period YYYY-MM]  Show workspace quotas, reserved allocations & metered usage
  billing status            Show current plan, subscription status & estimated charges
  billing plans             List versioned plans and availability
  billing profile           Show workspace billing profile
  billing invoices          List commercial invoices
  billing ledger            Show append-only billing ledger entries
  billing statements        List local billing statements
  operations get <id>       Get provisioning operation status
  operations wait <id>   Poll until operation finishes

Services:
  storage buckets list | create --project <id> --env <id> --name <name>
  storage objects list <bucketId>
  storage upload <bucketId> <key> <filePath>
  storage download <bucketId> <key> <outPath>
  storage copy <bucketId> <srcKey> <destKey>
  storage move <bucketId> <srcKey> <destKey>
  storage share list <bucketId> | create <bucketId> <key> [--expires 3600] | revoke <bucketId> <shareId>
  storage analytics <bucketId>
  storage usage <bucketId>
  databases list | create --project <id> --env <id> --name <name> | stats <dbId> | backups <dbId>
  databases backup-create <dbId> | backup-verify <backupId> | restore <dbId> <backupId> --target <name>
  auth instances list | create --project <id> --env <id> --name <name> | get <id> | email-settings <id>
  sites list | create --project <id> --env <id> --name <name> [--subdomain <s>]
  sites deploy <siteId> <zipPath> | deployments <siteId> | rollback <siteId> <depId>
  sites preview enable <siteId> <depId> | preview disable <siteId> <depId>
  sites backend-routes get <siteId> | set <siteId> --target <appId> --prefixes </api/*,/auth/*> | clear <siteId>
  deployments list [--type STATIC_SITE|CONTAINER_APP] [--status READY]
  cache list | get <cacheId> <key> | set <cacheId> <key> <value> [--ttl 300] | delete <cacheId> <key>
  queues list | status <queueId> | jobs <queueId> [--status S] [--name N] | enqueue <queueId> <jobName> <jsonPayload>
  queues backlog-cancel <queueId> [--name N] [--status S] [--older-than-hours H] --confirm
  schedules list | run-now <scheduleId> | pause <scheduleId> | resume <scheduleId> | runs <scheduleId>
  secrets list | get <secretId> | rotate <secretId> | retrieve <secretId> --confirm-plaintext
  builds create --project <id> --env <id> --repo <name> --file <zipPath> [--fixture static-nginx-alpine]
  builds status <buildId> | logs <buildId>
  images list
  containers list | create --project <id> --env <id> --name <name> --image <key> [--workload-type WEB_SERVICE|BACKGROUND_WORKER]
  containers deploy <appId> [--image <key> | --build <buildId>] | start|stop|restart <appId>
  containers env-set <appId> <KEY=VALUE> | bind-service <appId> <resourceId> [--prefix PFX] | recovery-events <appId>
  containers logs <appId> [--tail 100] | stats <appId> | rollback <appId> <depId>
`);
}

function formatTable(rows: Array<Record<string, unknown>>, cols: string[]) {
  if (rows.length === 0) {
    console.log('(no items)');
    return;
  }
  const widths = cols.map((c) =>
    Math.max(c.length, ...rows.map((r) => String(r[c] ?? '').slice(0, 48).length)),
  );
  console.log(cols.map((c, i) => c.padEnd(widths[i]!)).join('  '));
  console.log(widths.map((w) => '-'.repeat(w)).join('  '));
  for (const row of rows) {
    console.log(
      cols.map((c, i) => String(row[c] ?? '').slice(0, 48).padEnd(widths[i]!)).join('  '),
    );
  }
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    strict: false,
    options: {
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
      json: { type: 'boolean' },
      workspace: { type: 'string' },
      'base-url': { type: 'string' },
      project: { type: 'string' },
      env: { type: 'string' },
      name: { type: 'string' },
      subdomain: { type: 'string' },
      image: { type: 'string' },
      tail: { type: 'string' },
      period: { type: 'string' },
      repo: { type: 'string' },
      file: { type: 'string' },
      fixture: { type: 'string' },
      build: { type: 'string' },
      'workload-type': { type: 'string' },
      'heartbeat-path': { type: 'string' },
      'heartbeat-max-age': { type: 'string' },
      target: { type: 'string' },
      prefixes: { type: 'string' },
      prefix: { type: 'string' },
      status: { type: 'string' },
      'older-than-hours': { type: 'string' },
      confirm: { type: 'boolean' },
      'confirm-plaintext': { type: 'boolean' },
      'no-wait': { type: 'boolean' },
    },
  });

  if (values.version) {
    console.log(CLI_VERSION);
    return;
  }
  if (values.help || positionals.length === 0) {
    printHelp();
    return;
  }

  const cfg = await loadCliConfig();
  const baseUrl = (typeof values['base-url'] === 'string' ? values['base-url'] : cfg.baseUrl).replace(/\/+$/, '');
  const workspaceId = typeof values.workspace === 'string' ? values.workspace : cfg.workspaceId;
  const asJson = Boolean(values.json);

  const [cmd, sub, arg1, arg2, arg3] = positionals;

  if (cmd === 'login') {
    let key = process.env.DEVCLOUD_API_KEY?.trim();
    if (!key) {
      const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
      key = (await rl.question('Enter Developer API Key (dcloud_live_...): ')).trim();
      rl.close();
    }
    if (!key) throw new Error('API key is required.');
    const client = new DeveloperCloudClient({ baseUrl, apiKey: key });
    const who = await client.whoami();
    const storageMode = await saveApiKey(key);
    await saveCliConfig({ baseUrl, workspaceId: who.apiKey?.workspaceId ?? workspaceId });
    if (asJson) {
      console.log(JSON.stringify({ authenticated: true, storageMode, ...who }, null, 2));
    } else {
      console.log(`Authenticated as ${who.user.email} (${who.principalType}, stored via ${storageMode}).`);
      if (who.apiKey?.workspaceId) {
        console.log(`Active workspace set to ${who.apiKey.workspaceId}.`);
      }
    }
    return;
  }

  if (cmd === 'logout') {
    await clearApiKey();
    console.log(asJson ? '{"loggedOut":true}' : 'Cleared locally stored credentials.');
    return;
  }

  const apiKey = await loadApiKey();
  if (!apiKey) {
    throw new Error('Not authenticated. Run "devcloud login" or set DEVCLOUD_API_KEY.');
  }

  const client = new DeveloperCloudClient({ baseUrl, apiKey, workspaceId });
  const out = (data: unknown, tableCols?: string[]) => {
    if (asJson || !tableCols || !Array.isArray(data)) {
      console.log(JSON.stringify(data, null, 2));
    } else {
      formatTable(data as Array<Record<string, unknown>>, tableCols);
    }
  };

  if (cmd === 'whoami') {
    out(await client.whoami());
    return;
  }

  if (cmd === 'workspace') {
    if (sub === 'list') {
      out(await client.workspaces.list(), ['id', 'name', 'slug', 'role']);
      return;
    }
    if (sub === 'use' && arg1) {
      await saveCliConfig({ baseUrl, workspaceId: arg1 });
      console.log(asJson ? JSON.stringify({ workspaceId: arg1 }) : `Default workspace set to ${arg1}`);
      return;
    }
  }

  if (cmd === 'projects' && sub === 'list') {
    out(await client.workspaces.listProjects(), ['id', 'name', 'slug', 'status']);
    return;
  }

  if (cmd === 'environments' && sub === 'list' && arg1) {
    out(await client.workspaces.listEnvironments(arg1), ['id', 'name', 'slug', 'status']);
    return;
  }

  if (cmd === 'resources') {
    if (sub === 'list') {
      out(await client.resources.list(), ['id', 'name', 'type', 'status', 'provider']);
      return;
    }
    if (sub === 'get' && arg1) {
      out(await client.resources.get(arg1));
      return;
    }
  }

  if (cmd === 'usage') {
    const period = typeof values.period === 'string' ? values.period : undefined;
    const [quotas, details] = await Promise.all([
      client.workspaces.getQuotas(),
      client.workspaces.getUsageDetails(period).catch(() => null),
    ]);
    out(details ? { quotas, metered: details } : quotas);
    return;
  }

  if (cmd === 'billing') {
    const period = typeof values.period === 'string' ? values.period : undefined;
    if (sub === 'status') {
      out(await client.billing.getSummary(period));
      return;
    }
    if (sub === 'plans') {
      out(await client.billing.listPlans());
      return;
    }
    if (sub === 'profile') {
      out(await client.billing.getProfile());
      return;
    }
    if (sub === 'invoices') {
      out(await client.billing.listInvoices());
      return;
    }
    if (sub === 'ledger') {
      out(await client.billing.listLedger());
      return;
    }
    if (sub === 'statements') {
      out(await client.billing.listStatements(period));
      return;
    }
  }

  if (cmd === 'operations') {
    if (sub === 'get' && arg1) {
      out(await client.resources.getOperation(arg1));
      return;
    }
    if (sub === 'wait' && arg1) {
      const done = await client.resources.waitForOperation(arg1);
      out(done);
      return;
    }
  }

  if (cmd === 'storage') {
    if (sub === 'buckets' && arg1 === 'list') {
      out(await client.storage.listBuckets(), ['id', 'name', 'status', 'objectCount', 'usedBytes']);
      return;
    }
    if (sub === 'buckets' && arg1 === 'create') {
      const created = await client.storage.createBucket({
        projectId: String(values.project ?? ''),
        environmentId: String(values.env ?? ''),
        name: String(values.name ?? ''),
      });
      if (!values['no-wait']) await client.resources.waitForOperation(created.operation.id);
      out(created);
      return;
    }
    if (sub === 'objects' && arg1 === 'list' && arg2) {
      const res = (await client.storage.listObjects(arg2)) as { objects?: Array<Record<string, unknown>> };
      out(res.objects ?? res, ['key', 'sizeBytes', 'etag']);
      return;
    }
    if (sub === 'upload' && arg1 && arg2 && arg3) {
      const buf = await readFile(arg3);
      out(await client.storage.uploadObject(arg1, arg2, buf));
      return;
    }
    if (sub === 'download' && arg1 && arg2 && arg3) {
      const ab = await client.storage.downloadObject(arg1, arg2);
      await writeFile(arg3, Buffer.from(ab));
      console.log(asJson ? JSON.stringify({ downloaded: arg3 }) : `Downloaded ${arg2} -> ${arg3}`);
      return;
    }
    if (sub === 'usage' && arg1) {
      out(await client.storage.getBucketUsage(arg1));
      return;
    }
    if (sub === 'analytics' && arg1) {
      out(await client.storage.getBucketAnalytics(arg1));
      return;
    }
    if (sub === 'copy' && arg1 && arg2 && arg3) {
      out(await client.storage.copyObject(arg1, { sourceKey: arg2, destinationKey: arg3 }));
      return;
    }
    if (sub === 'move' && arg1 && arg2 && arg3) {
      out(await client.storage.moveObject(arg1, { sourceKey: arg2, destinationKey: arg3 }));
      return;
    }
    if (sub === 'share') {
      if (arg1 === 'list' && arg2) {
        out(await client.storage.listShareLinks(arg2), ['id', 'objectKey', 'expiresAt', 'revokedAt', 'downloadCount']);
        return;
      }
      if (arg1 === 'create' && arg2 && arg3) {
        out(
          await client.storage.createShareLink(arg2, {
            key: arg3,
            expiresInSeconds: values.expires ? Number(values.expires) : 3600,
          }),
        );
        return;
      }
      if (arg1 === 'revoke' && arg2 && arg3) {
        out(await client.storage.revokeShareLink(arg2, arg3));
        return;
      }
    }
  }

  if (cmd === 'databases') {
    if (sub === 'list') {
      out(await client.databases.list(), ['id', 'name', 'status', 'databaseName']);
      return;
    }
    if (sub === 'create') {
      const created = await client.databases.create({
        projectId: String(values.project ?? ''),
        environmentId: String(values.env ?? ''),
        name: String(values.name ?? ''),
      });
      if (!values['no-wait']) await client.resources.waitForOperation(created.operation.id);
      out(created);
      return;
    }
    if (sub === 'stats' && arg1) {
      out(await client.databases.getStats(arg1));
      return;
    }
    if (sub === 'backups' && arg1) {
      out(await client.databases.listBackups(arg1), ['id', 'status', 'sizeBytes', 'createdAt']);
      return;
    }
    if (sub === 'backup-create' && arg1) {
      out(await client.databases.createBackup(arg1));
      return;
    }
    if (sub === 'backup-verify' && arg1) {
      out(await client.databases.verifyBackup(arg1));
      return;
    }
    if (sub === 'restore' && arg1 && arg2) {
      out(await client.databases.restoreBackup(arg1, arg2, String(values.target ?? `${arg1}-restore`)));
      return;
    }
  }

  if (cmd === 'auth' && sub === 'instances') {
    if (arg1 === 'list') {
      out(await client.appAuth.list(), ['id', 'name', 'status', 'realmName']);
      return;
    }
    if (arg1 === 'create') {
      const created = await client.appAuth.create({
        projectId: String(values.project ?? ''),
        environmentId: String(values.env ?? ''),
        name: String(values.name ?? ''),
      });
      if (!values['no-wait']) await client.resources.waitForOperation(created.operation.id);
      out(created);
      return;
    }
    if (arg1 === 'get' && arg2) {
      out(await client.appAuth.get(arg2));
      return;
    }
    if (arg1 === 'email-settings' && arg2) {
      out(await client.appAuth.getEmailSettings(arg2));
      return;
    }
  }

  if (cmd === 'sites') {
    if (sub === 'list') {
      out(await client.staticHosting.list(), ['id', 'name', 'status', 'defaultHostname']);
      return;
    }
    if (sub === 'create') {
      const created = await client.staticHosting.create({
        projectId: String(values.project ?? ''),
        environmentId: String(values.env ?? ''),
        name: String(values.name ?? ''),
        subdomain: typeof values.subdomain === 'string' ? values.subdomain : undefined,
      });
      if (!values['no-wait']) await client.resources.waitForOperation(created.operation.id);
      out(created);
      return;
    }
    if (sub === 'deploy' && arg1 && arg2) {
      const zipBuf = await readFile(arg2);
      out(await client.staticHosting.deployZip(arg1, zipBuf));
      return;
    }
    if (sub === 'deployments' && arg1) {
      out(await client.staticHosting.listDeployments(arg1), ['id', 'versionNumber', 'status', 'fileCount']);
      return;
    }
    if (sub === 'rollback' && arg1 && arg2) {
      out(await client.staticHosting.activateDeployment(arg1, arg2));
      return;
    }
    if (sub === 'preview' && arg1 === 'enable' && arg2 && positionals[3]) {
      out(await client.staticHosting.enablePreview(arg2, positionals[3]));
      return;
    }
    if (sub === 'preview' && arg1 === 'disable' && arg2 && positionals[3]) {
      out(await client.staticHosting.disablePreview(arg2, positionals[3]));
      return;
    }
    if (sub === 'backend-routes') {
      if (arg1 === 'get' && arg2) {
        out(await client.staticHosting.getBackendRoutes(arg2));
        return;
      }
      if (arg1 === 'set' && arg2) {
        const prefixes = String(values.prefixes ?? '/api/*').split(',').map((s) => s.trim()).filter(Boolean);
        out(
          await client.staticHosting.setBackendRoutes(arg2, {
            targetContainerAppId: String(values.target ?? ''),
            pathPrefixes: prefixes,
          }),
        );
        return;
      }
      if (arg1 === 'clear' && arg2) {
        out(await client.staticHosting.clearBackendRoutes(arg2));
        return;
      }
    }
  }

  if (cmd === 'deployments' && sub === 'list') {
    const res = (await client.deployments.list({
      resourceType: typeof values.type === 'string' ? values.type : undefined,
      status: typeof values.status === 'string' ? values.status : undefined,
    })) as { items?: Array<Record<string, unknown>> };
    out(res.items ?? [], ['id', 'deploymentType', 'resourceName', 'versionNumber', 'status', 'isActive']);
    return;
  }

  if (cmd === 'cache') {
    if (sub === 'list') {
      out(await client.cache.list(), ['id', 'name', 'status', 'keyCount', 'usedBytes']);
      return;
    }
    if (sub === 'get' && arg1 && arg2) {
      out(await client.cache.get(arg1, arg2));
      return;
    }
    if (sub === 'set' && arg1 && arg2 && positionals[3] !== undefined) {
      out(await client.cache.set(arg1, arg2, positionals[3]));
      return;
    }
    if (sub === 'delete' && arg1 && arg2) {
      out(await client.cache.delete(arg1, arg2));
      return;
    }
  }

  if (cmd === 'queues') {
    if (sub === 'list') {
      out(await client.queues.list(), ['id', 'name', 'status', 'isPaused']);
      return;
    }
    if (sub === 'status' && arg1) {
      out(await client.queues.status(arg1));
      return;
    }
    if (sub === 'enqueue' && arg1 && arg2) {
      const payload = positionals[3] ? JSON.parse(positionals[3]) : {};
      out(await client.queues.enqueue(arg1, { name: arg2, payload }));
      return;
    }
    if (sub === 'jobs' && arg1) {
      const res = (await client.queues.listJobs(arg1, {
        status: typeof values.status === 'string' ? values.status : undefined,
        name: typeof values.name === 'string' ? values.name : undefined,
        olderThanHours: values['older-than-hours'] ? Number(values['older-than-hours']) : undefined,
      })) as { items?: Array<Record<string, unknown>> };
      out(res.items ?? [], ['id', 'name', 'status', 'attempts', 'createdAt']);
      return;
    }
    if (sub === 'backlog-cancel' && arg1) {
      if (!values.confirm) {
        throw new Error('Explicit --confirm flag is required to cancel queue backlog.');
      }
      out(
        await client.queues.cancelBacklog(arg1, {
          name: typeof values.name === 'string' ? values.name : undefined,
          status: typeof values.status === 'string' ? (values.status.toUpperCase() as 'WAITING' | 'DELAYED' | 'FAILED') : undefined,
          olderThanHours: values['older-than-hours'] ? Number(values['older-than-hours']) : undefined,
          confirm: true,
        }),
      );
      return;
    }
  }

  if (cmd === 'schedules') {
    if (sub === 'list') {
      out(await client.schedules.list(), ['id', 'name', 'cronExpression', 'enabled', 'nextRunAt']);
      return;
    }
    if (sub === 'run-now' && arg1) {
      out(await client.schedules.runNow(arg1));
      return;
    }
    if (sub === 'pause' && arg1) {
      out(await client.schedules.disable(arg1));
      return;
    }
    if (sub === 'resume' && arg1) {
      out(await client.schedules.enable(arg1));
      return;
    }
    if (sub === 'runs' && arg1) {
      out(await client.schedules.listRuns(arg1));
      return;
    }
  }

  if (cmd === 'secrets') {
    if (sub === 'list') {
      const res = (await client.secrets.list()) as { items?: Array<Record<string, unknown>> };
      out(res.items ?? [], ['id', 'name', 'status', 'currentVersion', 'maskedPreview']);
      return;
    }
    if (sub === 'get' && arg1) {
      out(await client.secrets.get(arg1));
      return;
    }
    if (sub === 'rotate' && arg1) {
      out(await client.secrets.rotate(arg1));
      return;
    }
    if (sub === 'retrieve' && arg1) {
      if (!values['confirm-plaintext']) {
        throw new Error(
          'Refusing plaintext output without --confirm-plaintext. Warning: terminal history and process environments may expose retrieved secrets.',
        );
      }
      console.error('WARNING: Printing secret to stdout. Avoid shell history/logs; value is never saved to CLI config.');
      out(await client.secrets.retrieve(arg1));
      return;
    }
  }

  if (cmd === 'repos') {
    if (sub === 'list') {
      const res = (await client.repositories.list()) as { repositories?: Array<Record<string, unknown>> };
      out(res.repositories ?? [], ['id', 'name', 'slug', 'provider', 'defaultBranch', 'headCommitSha']);
      return;
    }
    if (sub === 'get' && arg1) {
      out(await client.repositories.get(arg1));
      return;
    }
  }

  if (cmd === 'pipelines') {
    if (sub === 'list') {
      const res = (await client.pipelines.list()) as { pipelines?: Array<Record<string, unknown>> };
      out(res.pipelines ?? [], ['id', 'name', 'runnerType', 'triggerBranch', 'requireApproval']);
      return;
    }
    if (sub === 'trigger' && arg1) {
      out(await client.pipelines.trigger(arg1));
      return;
    }
    if (sub === 'status' && arg1) {
      out(await client.pipelines.getRun(arg1));
      return;
    }
  }

  if (cmd === 'observability') {
    if (sub === 'health') {
      const res = (await client.observability.health()) as { resources?: Array<Record<string, unknown>> };
      out(res.resources ?? [], ['resourceId', 'name', 'type', 'state', 'reason']);
      return;
    }
    if (sub === 'metrics' && arg1) {
      out(await client.observability.metrics(arg1, { metricKey: typeof values.metric === 'string' ? values.metric : undefined }));
      return;
    }
    if (sub === 'logs') {
      const res = (await client.observability.logs({ limit: 30 })) as { items?: Array<Record<string, unknown>> };
      out(res.items ?? [], ['occurredAt', 'severity', 'serviceType', 'message']);
      return;
    }
    if (sub === 'rules') {
      const res = (await client.observability.listRules()) as { rules?: Array<Record<string, unknown>> };
      out(res.rules ?? [], ['id', 'name', 'conditionType', 'threshold', 'enabled']);
      return;
    }
    if (sub === 'incidents') {
      const res = (await client.observability.listIncidents()) as { incidents?: Array<Record<string, unknown>> };
      out(res.incidents ?? [], ['id', 'status', 'conditionType', 'summary', 'openedAt']);
      return;
    }
    if (sub === 'ack' && arg1) {
      out(await client.observability.acknowledgeIncident(arg1));
      return;
    }
  }

  if (cmd === 'builds') {
    if (sub === 'create') {
      const zipBuf = await readFile(String(values.file ?? ''));
      out(
        await client.builds.uploadZip(
          {
            projectId: String(values.project ?? ''),
            environmentId: String(values.env ?? ''),
            repoName: String(values.repo ?? ''),
            fixtureKey: typeof values.fixture === 'string' ? values.fixture : 'static-nginx-alpine',
          },
          zipBuf,
        ),
      );
      return;
    }
    if (sub === 'status' && arg1) {
      out(await client.builds.get(arg1));
      return;
    }
    if (sub === 'logs' && arg1) {
      const b = (await client.builds.get(arg1)) as { logsText?: string };
      console.log(asJson ? JSON.stringify(b) : b.logsText ?? '');
      return;
    }
  }

  if (cmd === 'images' && sub === 'list') {
    out(await client.builds.listImages(), ['id', 'name', 'repositoryPath', 'totalBytes']);
    return;
  }

  if (cmd === 'containers') {
    if (sub === 'list') {
      out(await client.containers.list(), ['id', 'name', 'workloadType', 'runtimeState', 'healthStatus']);
      return;
    }
    if (sub === 'create') {
      const created = await client.containers.create({
        projectId: String(values.project ?? ''),
        environmentId: String(values.env ?? ''),
        name: String(values.name ?? ''),
        subdomain: typeof values.subdomain === 'string' ? values.subdomain : undefined,
        workloadType:
          typeof values['workload-type'] === 'string'
            ? (values['workload-type'].toUpperCase() as 'WEB_SERVICE' | 'BACKGROUND_WORKER')
            : undefined,
        approvedImageKey: String(values.image ?? 'whoami-http'),
        healthHeartbeatPath:
          typeof values['heartbeat-path'] === 'string' ? values['heartbeat-path'] : undefined,
        healthHeartbeatMaxAgeSec: values['heartbeat-max-age']
          ? Number(values['heartbeat-max-age'])
          : undefined,
      });
      if (!values['no-wait']) await client.resources.waitForOperation(created.operation.id);
      out(created);
      return;
    }
    if (sub === 'env-set' && arg1 && arg2) {
      const eq = arg2.indexOf('=');
      if (eq <= 0) throw new Error('Expected KEY=VALUE');
      const key = arg2.slice(0, eq);
      const value = arg2.slice(eq + 1);
      out(await client.containers.setEnv(arg1, [{ key, value, isSecret: false }]));
      return;
    }
    if (sub === 'bind-service' && arg1 && arg2) {
      out(
        await client.containers.bindService(arg1, {
          resourceId: arg2,
          envVarPrefix: typeof values.prefix === 'string' ? values.prefix : undefined,
        }),
      );
      return;
    }
    if (sub === 'recovery-events' && arg1) {
      out(await client.containers.recoveryEvents(arg1), ['id', 'eventType', 'status', 'message', 'createdAt']);
      return;
    }
    if (sub === 'deploy' && arg1) {
      if (typeof values.build === 'string' && values.build) {
        out(await client.containers.deployBuild(arg1, values.build));
      } else {
        out(
          await client.containers.deploy(arg1, {
            approvedImageKey: String(values.image ?? 'whoami-http'),
          }),
        );
      }
      return;
    }
    if (sub === 'logs' && arg1) {
      const res = await client.containers.logs(arg1, values.tail ? Number(values.tail) : 100);
      if (asJson) console.log(JSON.stringify(res, null, 2));
      else for (const line of res.lines) console.log(line);
      return;
    }
    if (sub === 'stats' && arg1) {
      out(await client.containers.stats(arg1));
      return;
    }
    if (sub === 'start' && arg1) {
      out(await client.containers.start(arg1));
      return;
    }
    if (sub === 'stop' && arg1) {
      out(await client.containers.stop(arg1));
      return;
    }
    if (sub === 'restart' && arg1) {
      out(await client.containers.restart(arg1));
      return;
    }
    if (sub === 'rollback' && arg1 && arg2) {
      out(await client.containers.rollback(arg1, arg2));
      return;
    }
  }

  throw new Error(`Unknown or incomplete command: ${positionals.join(' ')}`);
}

main().catch((err) => {
  if (err instanceof DeveloperCloudError) {
    console.error(`[${err.code}${err.status ? ` HTTP ${err.status}` : ''}] ${err.message}`);
  } else {
    console.error(err instanceof Error ? err.message : String(err));
  }
  process.exit(1);
});
