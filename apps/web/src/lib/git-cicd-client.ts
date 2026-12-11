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
    let msg = `Request failed (${res.status})`;
    try {
      const d = (await res.json()) as { message?: string | string[] };
      if (Array.isArray(d.message)) msg = d.message.join(', ');
      else if (d.message) msg = d.message;
    } catch {}
    throw new Error(msg);
  }
  return (await res.json()) as T;
}

export interface GitProviderStatus {
  activeProvider: string;
  managedGitRoot: string;
  externalProviders: Array<{
    provider: string;
    configured: boolean;
    enabled: boolean;
    reason: string;
  }>;
}

export interface RepositoryBindingItem {
  id: string;
  applicationId: string;
  repositoryId: string;
  branch: string;
  autoTrigger: boolean;
  application?: { id: string; name: string; slug: string; status: string };
}

export interface RepositoryItem {
  id: string;
  workspaceId: string;
  name: string;
  slug: string;
  provider: string;
  defaultBranch: string;
  storagePath: string;
  headCommitSha: string | null;
  headCommitMessage: string | null;
  templateSourceKey: string | null;
  status: string;
  createdAt: string;
  updatedAt: string;
  bindings: RepositoryBindingItem[];
  _count?: { pipelineRuns: number };
}

export interface GitBranchSummary {
  name: string;
  commitSha: string;
  isDefault: boolean;
}

export interface GitCommitSummary {
  sha: string;
  shortSha: string;
  author: string;
  date: string;
  message: string;
}

export interface GitRepoTreeEntry {
  path: string;
  type: 'blob' | 'tree';
  sizeBytes?: number;
}

export interface PipelineStageItem {
  id: string;
  stageOrder: number;
  stageKey: string;
  label: string;
  status: 'PENDING' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'SKIPPED' | 'BLOCKED';
  logOutput: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface PipelineArtifactItem {
  id: string;
  commitSha: string;
  artifactPath: string;
  sha256: string;
  sizeBytes: string;
  fileCount: number;
  createdAt: string;
}

export interface DeploymentApprovalItem {
  id: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  requestedByUserId: string | null;
  decidedByUserId: string | null;
  decisionReason: string | null;
  decidedAt: string | null;
  createdAt: string;
}

export interface PipelineRunItem {
  id: string;
  pipelineId: string;
  runNumber: number;
  commitSha: string;
  branch: string;
  status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED' | 'CANCELLED' | 'BLOCKED';
  triggerSource: string;
  errorCode: string | null;
  errorMessage: string | null;
  deployedSiteId: string | null;
  deployedVersion: number | null;
  deployedUrl: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  createdAt: string;
  stages?: PipelineStageItem[];
  artifacts?: PipelineArtifactItem[];
  approvals?: DeploymentApprovalItem[];
}

export interface PipelineDefinitionItem {
  id: string;
  workspaceId: string;
  applicationId: string;
  projectId: string;
  environmentId: string;
  name: string;
  runnerType: string;
  triggerBranch: string;
  requireApproval: boolean;
  createdAt: string;
  application?: {
    id: string;
    name: string;
    slug: string;
    status: string;
    repositoryBindings?: Array<{
      id: string;
      branch: string;
      repository: { id: string; name: string; slug: string; headCommitSha: string | null };
    }>;
  };
  environment?: { id: string; name: string; slug: string };
  runs: PipelineRunItem[];
}

export const gitCicdClient = {
  listRepositories(workspaceId: string) {
    return requestJson<{ providerStatus: GitProviderStatus; repositories: RepositoryItem[] }>(
      `/api/v1/workspaces/${workspaceId}/repositories`,
    );
  },
  createRepository(workspaceId: string, body: { name: string; defaultBranch?: string; templateKey?: string }) {
    return requestJson<RepositoryItem>(`/api/v1/workspaces/${workspaceId}/repositories`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  getRepositoryDetail(workspaceId: string, repoId: string, branch?: string) {
    const q = branch ? `?branch=${encodeURIComponent(branch)}` : '';
    return requestJson<{
      repository: RepositoryItem;
      branches: GitBranchSummary[];
      commits: GitCommitSummary[];
      files: GitRepoTreeEntry[];
      activeBranch: string;
    }>(`/api/v1/workspaces/${workspaceId}/repositories/${repoId}${q}`);
  },
  readRepositoryFile(workspaceId: string, repoId: string, path: string, ref?: string) {
    const params = new URLSearchParams({ path });
    if (ref) params.set('ref', ref);
    return requestJson<{ path: string; ref: string; content: string }>(
      `/api/v1/workspaces/${workspaceId}/repositories/${repoId}/file?${params.toString()}`,
    );
  },
  bindApplication(workspaceId: string, repoId: string, body: { applicationId: string; branch?: string; autoTrigger?: boolean }) {
    return requestJson<RepositoryBindingItem>(
      `/api/v1/workspaces/${workspaceId}/repositories/${repoId}/bindings`,
      { method: 'POST', body: JSON.stringify(body) },
    );
  },
  commitFixtureChange(workspaceId: string, repoId: string, body: { relPath: string; content: string; message: string }) {
    return requestJson<{ commitSha: string; message: string }>(
      `/api/v1/workspaces/${workspaceId}/repositories/${repoId}/commits`,
      { method: 'POST', body: JSON.stringify(body) },
    );
  },
  listPipelines(workspaceId: string) {
    return requestJson<{
      runnerStatus: {
        activeRunner: string;
        woodpeckerEnabled: boolean;
        arbitraryBuildsEnabled: boolean;
      };
      pipelines: PipelineDefinitionItem[];
    }>(`/api/v1/workspaces/${workspaceId}/pipelines`);
  },
  createPipeline(
    workspaceId: string,
    body: {
      applicationId: string;
      environmentId?: string;
      name: string;
      triggerBranch?: string;
      requireApproval?: boolean;
    },
  ) {
    return requestJson<PipelineDefinitionItem>(`/api/v1/workspaces/${workspaceId}/pipelines`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },
  getPipelineDetail(workspaceId: string, pipelineId: string) {
    return requestJson<PipelineDefinitionItem>(
      `/api/v1/workspaces/${workspaceId}/pipelines/${pipelineId}`,
    );
  },
  triggerRun(workspaceId: string, pipelineId: string, body?: { idempotencyKey?: string; commitSha?: string }) {
    return requestJson<{ idempotent: boolean; run: PipelineRunItem }>(
      `/api/v1/workspaces/${workspaceId}/pipelines/${pipelineId}/runs`,
      { method: 'POST', body: JSON.stringify(body ?? {}) },
    );
  },
  approveDeployment(
    workspaceId: string,
    runId: string,
    approvalId: string,
    body: { decision: 'APPROVED' | 'REJECTED'; reason?: string },
  ) {
    return requestJson<PipelineRunItem>(
      `/api/v1/workspaces/${workspaceId}/pipelines/runs/${runId}/approvals/${approvalId}`,
      { method: 'POST', body: JSON.stringify(body) },
    );
  },
  cancelRun(workspaceId: string, runId: string) {
    return requestJson<PipelineRunItem>(
      `/api/v1/workspaces/${workspaceId}/pipelines/runs/${runId}/cancel`,
      { method: 'POST', body: JSON.stringify({}) },
    );
  },
};
