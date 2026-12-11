export interface UnifiedDeploymentItem {
  id: string;
  deploymentType: 'STATIC_SITE' | 'CONTAINER_APP';
  resourceId: string;
  targetId: string;
  resourceName: string;
  resourceSlug: string;
  projectName: string;
  environmentName: string;
  versionNumber: number;
  status: string;
  isActive: boolean;
  activeVersionNumber: number | null;
  healthStatus: string;
  runtimeState: string | null;
  artifactSizeBytes: number | null;
  imageDigest: string | null;
  deploymentUrl: string | null;
  previewUrl: string | null;
  previewEnabled: boolean;
  previewExpiresAt: string | null;
  sourceMetadata: Record<string, unknown> | null;
  createdAt: string;
  activatedAt: string | null;
}

export interface UnifiedDeploymentListResponse {
  items: UnifiedDeploymentItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export async function listWorkspaceDeployments(
  workspaceId: string,
  params?: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
    resourceType?: string;
    applicationId?: string;
  },
): Promise<UnifiedDeploymentListResponse> {
  const qs = new URLSearchParams();
  if (params?.page) qs.set('page', String(params.page));
  if (params?.limit) qs.set('limit', String(params.limit));
  if (params?.search) qs.set('search', params.search);
  if (params?.status && params.status !== 'ALL') qs.set('status', params.status);
  if (params?.resourceType && params.resourceType !== 'ALL') qs.set('resourceType', params.resourceType);
  if (params?.applicationId) qs.set('applicationId', params.applicationId);

  const res = await fetch(
    `/api/v1/workspaces/${encodeURIComponent(workspaceId)}/deployments?${qs.toString()}`,
    { credentials: 'include', cache: 'no-store' },
  );
  if (!res.ok) {
    throw new Error(`Failed to load deployments (${res.status})`);
  }
  return (await res.json()) as UnifiedDeploymentListResponse;
}
