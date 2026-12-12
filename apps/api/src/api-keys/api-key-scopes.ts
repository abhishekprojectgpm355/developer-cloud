export const DEVELOPER_API_SCOPES = [
  { scope: 'workspace:read', description: 'Read workspace metadata, quotas, and usage.' },
  { scope: 'projects:read', description: 'List and inspect projects and environments.' },
  { scope: 'resources:read', description: 'List and inspect resources and provisioning operations.' },
  { scope: 'resources:create', description: 'Create/provision new resources.' },
  { scope: 'resources:manage', description: 'Retry failed provisioning operations.' },
  { scope: 'storage:read', description: 'List object storage buckets and objects, download objects.' },
  { scope: 'storage:write', description: 'Create buckets, upload and delete objects.' },
  { scope: 'databases:read', description: 'List PostgreSQL databases, metadata, and stats.' },
  { scope: 'databases:manage', description: 'Create PostgreSQL databases and backups.' },
  { scope: 'app-auth:read', description: 'List authentication instances, clients, and users.' },
  { scope: 'app-auth:manage', description: 'Create authentication instances, clients, and manage app users.' },
  { scope: 'static-hosting:read', description: 'List static websites and deployment history.' },
  { scope: 'static-hosting:deploy', description: 'Create static sites, upload ZIPs, and roll back.' },
  { scope: 'containers:read', description: 'List container apps, deployments, and stats.' },
  { scope: 'containers:deploy', description: 'Create container apps, deploy versions, and roll back.' },
  { scope: 'containers:operate', description: 'Start, stop, and restart container applications.' },
  { scope: 'containers:logs', description: 'Read bounded container application logs.' },
  { scope: 'cache:read', description: 'Read cache instances, keys, and values.' },
  { scope: 'cache:write', description: 'Set, expire, increment, and delete cache entries.' },
  { scope: 'queues:read', description: 'Read message queues, jobs, and metrics.' },
  { scope: 'queues:write', description: 'Enqueue, claim, acknowledge, fail, and manage queue jobs.' },
  { scope: 'schedules:read', description: 'List scheduled jobs and execution history.' },
  { scope: 'schedules:write', description: 'Create, enable, disable, and trigger scheduled jobs.' },
  { scope: 'secrets:read', description: 'List secret metadata, versions, and bindings (no values).' },
  { scope: 'secrets:retrieve', description: 'Retrieve authorized runtime secret values.' },
  { scope: 'secrets:write', description: 'Create, update, restore, and bind secrets.' },
  { scope: 'repos:read', description: 'List managed Git repositories, branches, commits, and files.' },
  { scope: 'repos:write', description: 'Create managed Git repositories and bind applications.' },
  { scope: 'pipelines:read', description: 'List CI/CD pipelines, runs, stages, and artifacts.' },
  { scope: 'pipelines:trigger', description: 'Create CI/CD pipelines and trigger or cancel runs.' },
  { scope: 'observability:read', description: 'Read resource metrics, health, logs, alert rules, and incidents.' },
  { scope: 'observability:manage', description: 'Create/update alert rules and acknowledge/resolve incidents.' },
  { scope: 'billing:read', description: 'Read workspace billing summary, estimates, and statements.' },
  { scope: 'subdomains:read', description: 'List workspace reserved subdomains and DNS targets.' },
  { scope: 'subdomains:manage', description: 'Reserve, configure CNAME/TXT, and release workspace subdomains.' },
] as const;

export type DeveloperApiScope = (typeof DEVELOPER_API_SCOPES)[number]['scope'];

const VALID_SCOPE_SET = new Set<string>(DEVELOPER_API_SCOPES.map((s) => s.scope));

export function isValidDeveloperScope(scope: string): scope is DeveloperApiScope {
  return VALID_SCOPE_SET.has(scope);
}

export interface RoutePolicy {
  sessionOnly?: boolean;
  requiredScope?: DeveloperApiScope;
  reason?: string;
}

export function resolveApiKeyRoutePolicy(method: string, path: string): RoutePolicy {
  const m = method.toUpperCase();
  const cleanPath = (path.split('?')[0] ?? path).toLowerCase().replace(/\/$/, '');

  // Platform admin is strictly session-only
  if (cleanPath.startsWith('/api/v1/admin')) {
    return { sessionOnly: true, reason: 'Platform administration requires a browser session.' };
  }

  // API key self-management is session-only
  if (/^\/api\/v1\/workspaces\/[^/]+\/api-keys/.test(cleanPath)) {
    return { sessionOnly: true, reason: 'API keys cannot create, list, or revoke API keys.' };
  }

  // Sensitive credential reveal / rotation / confidential client secret management are session-only
  if (
    /\/databases\/[^/]+\/(credentials|rotate-password|terminate-sessions)/.test(cleanPath) ||
    /\/databases\/[^/]+\/backups\/cleanup/.test(cleanPath) ||
    /\/app-auth\/[^/]+\/clients\/[^/]+\/(secret|rotate-secret)/.test(cleanPath)
  ) {
    return { sessionOnly: true, reason: 'Credential reveal, session termination, and secret rotation are session-only.' };
  }

  // Destructive top-level resource deletion is session-only
  if (
    m === 'DELETE' &&
    (/^\/api\/v1\/workspaces\/[^/]+\/resources\/[^/]+$/.test(cleanPath) ||
      /^\/api\/v1\/workspaces\/[^/]+\/storage\/buckets\/[^/]+$/.test(cleanPath) ||
      /^\/api\/v1\/workspaces\/[^/]+\/databases\/[^/]+$/.test(cleanPath) ||
      /^\/api\/v1\/workspaces\/[^/]+\/app-auth\/[^/]+$/.test(cleanPath) ||
      /^\/api\/v1\/workspaces\/[^/]+\/static-sites\/[^/]+$/.test(cleanPath) ||
      /^\/api\/v1\/workspaces\/[^/]+\/container-apps\/[^/]+$/.test(cleanPath))
  ) {
    return { sessionOnly: true, reason: 'Destructive resource deletion requires a browser session.' };
  }

  if (cleanPath === '/api/v1/whoami' || cleanPath === '/api/v1/workspaces') {
    return m === 'GET' || m === 'HEAD'
      ? { requiredScope: 'workspace:read' }
      : { sessionOnly: true, reason: 'Workspace creation requires a browser session.' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/(quotas|usage|entitlements|service-availability)/.test(cleanPath)) {
    return m === 'GET'
      ? { requiredScope: 'workspace:read' }
      : { sessionOnly: true, reason: 'Workspace quota/usage mutations are session-only.' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/billing/.test(cleanPath)) {
    return m === 'GET'
      ? { requiredScope: 'billing:read' }
      : { sessionOnly: true, reason: 'Billing and budget mutations require a browser session.' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/projects\/[^/]+\/environments\/[^/]+\/(resources|overview|global-search)/.test(cleanPath)) {
    return m === 'GET' ? { requiredScope: 'resources:read' } : { requiredScope: 'resources:create' };
  }
  if (/^\/api\/v1\/workspaces\/[^/]+\/projects\/[^/]+\/environments\/[^/]+\/databases/.test(cleanPath)) {
    return m === 'GET' ? { requiredScope: 'databases:read' } : { requiredScope: 'databases:manage' };
  }
  if (/^\/api\/v1\/workspaces\/[^/]+\/projects\/[^/]+\/environments\/[^/]+\/storage/.test(cleanPath)) {
    return m === 'GET' ? { requiredScope: 'storage:read' } : { requiredScope: 'storage:write' };
  }
  if (/^\/api\/v1\/workspaces\/[^/]+\/projects\/[^/]+\/environments\/[^/]+\/(auth|static-hosting|applications|workers|queues|schedules|cache|secrets)/.test(cleanPath)) {
    return m === 'GET'
      ? { requiredScope: 'resources:read' }
      : { sessionOnly: true, reason: 'Environment resource mutations require a browser session or specific service endpoint.' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/projects/.test(cleanPath)) {
    return m === 'GET'
      ? { requiredScope: 'projects:read' }
      : { sessionOnly: true, reason: 'Project/environment mutations are session-only.' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/resources/.test(cleanPath) || /\/operations/.test(cleanPath)) {
    if (m === 'GET') return { requiredScope: 'resources:read' };
    if (cleanPath.endsWith('/retry')) return { requiredScope: 'resources:manage' };
    return { requiredScope: 'resources:create' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/storage/.test(cleanPath)) {
    if (m === 'GET' || cleanPath.endsWith('/presign-download')) return { requiredScope: 'storage:read' };
    return { requiredScope: 'storage:write' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/databases/.test(cleanPath)) {
    if (m === 'GET') return { requiredScope: 'databases:read' };
    return { requiredScope: 'databases:manage' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/app-auth/.test(cleanPath)) {
    if (m === 'GET') return { requiredScope: 'app-auth:read' };
    return { requiredScope: 'app-auth:manage' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/static-sites/.test(cleanPath)) {
    if (m === 'GET') return { requiredScope: 'static-hosting:read' };
    return { requiredScope: 'static-hosting:deploy' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/(builds|images)/.test(cleanPath)) {
    if (m === 'GET') return { requiredScope: 'containers:read' };
    return { requiredScope: 'containers:deploy' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/container-apps/.test(cleanPath)) {
    if (cleanPath.endsWith('/logs')) return { requiredScope: 'containers:logs' };
    if (/\/(start|stop|restart)$/.test(cleanPath)) return { requiredScope: 'containers:operate' };
    if (m === 'GET') return { requiredScope: 'containers:read' };
    return { requiredScope: 'containers:deploy' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/caches/.test(cleanPath)) {
    if (m === 'DELETE' && /^\/api\/v1\/workspaces\/[^/]+\/caches\/[^/]+$/.test(cleanPath)) {
      return { sessionOnly: true, reason: 'Deleting a cache instance requires a browser session.' };
    }
    if (m === 'GET') return { requiredScope: 'cache:read' };
    return { requiredScope: 'cache:write' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/queues/.test(cleanPath)) {
    if (m === 'DELETE' && /^\/api\/v1\/workspaces\/[^/]+\/queues\/[^/]+$/.test(cleanPath)) {
      return { sessionOnly: true, reason: 'Deleting a message queue requires a browser session.' };
    }
    if (m === 'GET') return { requiredScope: 'queues:read' };
    return { requiredScope: 'queues:write' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/schedules/.test(cleanPath)) {
    if (m === 'DELETE' && /^\/api\/v1\/workspaces\/[^/]+\/schedules\/[^/]+$/.test(cleanPath)) {
      return { sessionOnly: true, reason: 'Deleting a scheduled job requires a browser session.' };
    }
    if (m === 'GET') return { requiredScope: 'schedules:read' };
    return { requiredScope: 'schedules:write' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/secrets/.test(cleanPath)) {
    if (m === 'DELETE' || cleanPath.endsWith('/revoke')) {
      return { sessionOnly: true, reason: 'Revoking or deleting secrets requires a browser session.' };
    }
    if (cleanPath.endsWith('/retrieve')) return { requiredScope: 'secrets:retrieve' };
    if (m === 'GET') return { requiredScope: 'secrets:read' };
    return { requiredScope: 'secrets:write' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/repositories/.test(cleanPath)) {
    if (m === 'DELETE') {
      return { sessionOnly: true, reason: 'Deleting repositories or bindings requires a browser session.' };
    }
    if (m === 'GET') return { requiredScope: 'repos:read' };
    return { requiredScope: 'repos:write' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/pipelines/.test(cleanPath)) {
    if (/\/approvals\//.test(cleanPath)) {
      return { sessionOnly: true, reason: 'Production deployment approvals require a browser session.' };
    }
    if (m === 'GET') return { requiredScope: 'pipelines:read' };
    return { requiredScope: 'pipelines:trigger' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/observability/.test(cleanPath)) {
    if (m === 'DELETE' || cleanPath.endsWith('/settings')) {
      return { sessionOnly: true, reason: 'Updating monitoring settings or deleting alert rules requires a browser session.' };
    }
    if (m === 'GET') return { requiredScope: 'observability:read' };
    return { requiredScope: 'observability:manage' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+\/subdomains/.test(cleanPath)) {
    if (m === 'GET') return { requiredScope: 'subdomains:read' };
    return { requiredScope: 'subdomains:manage' };
  }

  if (/^\/api\/v1\/workspaces\/[^/]+(\/(overview|search))?$/.test(cleanPath) && m === 'GET') {
    return { requiredScope: 'workspace:read' };
  }

  return { sessionOnly: true, reason: 'Endpoint is not enabled for API key access.' };
}
