export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'DEVELOPER' | 'VIEWER';
export type LifecycleStatus = 'ACTIVE' | 'ARCHIVED';

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  status: LifecycleStatus;
  role: WorkspaceRole;
  projectCount: number;
  memberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface EnvironmentItem {
  id: string;
  workspaceId: string;
  projectId: string;
  name: string;
  slug: string;
  description: string | null;
  status: LifecycleStatus;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSummary {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  description: string | null;
  status: LifecycleStatus;
  environmentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectDetail extends Omit<ProjectSummary, 'environmentCount'> {
  environmentCount: number;
  environments: EnvironmentItem[];
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    credentials: 'include',
    cache: 'no-store',
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = (await res.json()) as { message?: string | string[] };
      if (Array.isArray(body?.message)) message = body.message.join(', ');
      else if (typeof body?.message === 'string') message = body.message;
    } catch {
      // ignore parse failure
    }
    throw new Error(message);
  }
  return (await res.json()) as T;
}

export function listWorkspaces(): Promise<WorkspaceSummary[]> {
  return requestJson<WorkspaceSummary[]>('/api/v1/workspaces');
}

export function createWorkspace(input: { name: string; slug?: string }): Promise<WorkspaceSummary> {
  return requestJson<WorkspaceSummary>('/api/v1/workspaces', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function updateWorkspace(workspaceId: string, input: { name?: string; status?: LifecycleStatus }): Promise<WorkspaceSummary> {
  return requestJson<WorkspaceSummary>(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}`, {
    method: 'PATCH',
    body: JSON.stringify(input),
  });
}

export function listProjects(workspaceId: string): Promise<ProjectSummary[]> {
  return requestJson<ProjectSummary[]>(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects`);
}

export function createProject(
  workspaceId: string,
  input: { name: string; slug?: string; description?: string },
): Promise<ProjectSummary> {
  return requestJson<ProjectSummary>(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function getProject(workspaceId: string, projectId: string): Promise<ProjectDetail> {
  return requestJson<ProjectDetail>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}`,
  );
}

export function updateProject(
  workspaceId: string,
  projectId: string,
  input: { name?: string; description?: string | null; status?: LifecycleStatus },
): Promise<ProjectSummary> {
  return requestJson<ProjectSummary>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
}

export function archiveProject(workspaceId: string, projectId: string): Promise<ProjectSummary> {
  return requestJson<ProjectSummary>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/archive`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export function createEnvironment(
  workspaceId: string,
  projectId: string,
  input: { name: string; slug?: string; description?: string },
): Promise<EnvironmentItem> {
  return requestJson<EnvironmentItem>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/environments`,
    {
      method: 'POST',
      body: JSON.stringify(input),
    },
  );
}

export function updateEnvironment(
  workspaceId: string,
  projectId: string,
  environmentId: string,
  input: { name?: string; description?: string | null; status?: LifecycleStatus },
): Promise<EnvironmentItem> {
  return requestJson<EnvironmentItem>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/environments/${encodeURIComponent(environmentId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(input),
    },
  );
}

export function archiveEnvironment(
  workspaceId: string,
  projectId: string,
  environmentId: string,
): Promise<EnvironmentItem> {
  return requestJson<EnvironmentItem>(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/projects/${encodeURIComponent(projectId)}/environments/${encodeURIComponent(environmentId)}/archive`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export interface WorkspaceMemberItem {
  id: string;
  workspaceId: string;
  userId: string;
  role: WorkspaceRole;
  name: string;
  email: string;
  joinedAt: string;
}

export type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'REVOKED' | 'EXPIRED';

export interface WorkspaceInvitationItem {
  id: string;
  workspaceId: string;
  recipientEmail: string;
  role: WorkspaceRole;
  status: InvitationStatus;
  expiresAt: string;
  createdAt: string;
  acceptedAt?: string | null;
  invitationUrl?: string;
}

export interface AuditEventItem {
  id: string;
  workspaceId: string;
  actorUserId: string;
  action: string;
  targetType: string;
  targetId: string;
  metadata: Record<string, unknown> | null;
  createdAt: string;
  actor: { id: string; name: string; email: string };
}

export interface PaginatedResponse<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}

export function listMembers(workspaceId: string, limit = 50, offset = 0): Promise<PaginatedResponse<WorkspaceMemberItem>> {
  return requestJson(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/members?limit=${limit}&offset=${offset}`);
}

export function updateMemberRole(workspaceId: string, memberId: string, role: WorkspaceRole): Promise<WorkspaceMemberItem> {
  return requestJson(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(memberId)}`, {
    method: 'PATCH',
    body: JSON.stringify({ role }),
  });
}

export function removeMember(workspaceId: string, memberId: string): Promise<{ removed: boolean }> {
  return requestJson(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/members/${encodeURIComponent(memberId)}`, {
    method: 'DELETE',
  });
}

export function leaveWorkspace(workspaceId: string): Promise<{ left: boolean }> {
  return requestJson(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/leave`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export function listInvitations(workspaceId: string, limit = 50, offset = 0): Promise<PaginatedResponse<WorkspaceInvitationItem>> {
  return requestJson(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/invitations?limit=${limit}&offset=${offset}`);
}

export function createInvitation(
  workspaceId: string,
  input: { email: string; role: WorkspaceRole },
): Promise<WorkspaceInvitationItem> {
  return requestJson(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/invitations`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export function revokeInvitation(workspaceId: string, invitationId: string): Promise<WorkspaceInvitationItem> {
  return requestJson(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/invitations/${encodeURIComponent(invitationId)}/revoke`,
    { method: 'POST', body: JSON.stringify({}) },
  );
}

export function acceptInvitation(token: string): Promise<{ accepted: boolean; workspaceId: string; workspaceName: string; role: WorkspaceRole }> {
  return requestJson('/api/v1/invitations/accept', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
}

export function declineInvitation(token: string): Promise<{ declined: boolean }> {
  return requestJson('/api/v1/invitations/decline', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
}

export function listAuditEvents(workspaceId: string, limit = 50, offset = 0): Promise<PaginatedResponse<AuditEventItem>> {
  return requestJson(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/audit-events?limit=${limit}&offset=${offset}`);
}

export function getDevVerification(): Promise<{ emailVerified: boolean; verificationUrl: string | null }> {
  return requestJson('/api/v1/users/me/dev-verification');
}

export function requestDevVerification(): Promise<{ emailVerified: boolean; verificationUrl: string | null }> {
  return requestJson('/api/v1/users/me/request-verification', {
    method: 'POST',
    body: JSON.stringify({}),
  });
}

export interface WorkspaceSearchResult {
  category: string;
  id: string;
  title: string;
  subtitle: string;
  href: string;
}

export function searchWorkspace(workspaceId: string, q: string): Promise<{ query: string; results: WorkspaceSearchResult[] }> {
  return requestJson(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/search?q=${encodeURIComponent(q)}`);
}

export interface WorkspaceOverviewResponse {
  applicationCount: number;
  projectCount: number;
  totalResources: number;
  resourcesByType: Record<string, number>;
  healthCounts: {
    HEALTHY: number;
    DEGRADED: number;
    UNHEALTHY: number;
    STOPPED: number;
    STALE: number;
    UNAVAILABLE: number;
  };
  activeDeploymentsCount: number;
  openIncidentsCount: number;
  recentFailedOperations: Array<{
    id: string;
    type: string;
    resourceId: string;
    errorCode: string | null;
    errorMessage: string | null;
    updatedAt: string;
  }>;
  recentActivity: Array<{
    id: string;
    action: string;
    targetType: string;
    targetId: string | null;
    createdAt: string;
  }>;
  lastTelemetryAt: string | null;
  onboarding: {
    hasProject: boolean;
    hasApplication: boolean;
    hasResource: boolean;
    hasDeployment: boolean;
    hasPipeline: boolean;
  };
}

export function getWorkspaceOverview(workspaceId: string): Promise<WorkspaceOverviewResponse> {
  return requestJson(`/api/v1/workspaces/${encodeURIComponent(workspaceId)}/overview`);
}
