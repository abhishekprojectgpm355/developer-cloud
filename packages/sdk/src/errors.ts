export class DeveloperCloudError extends Error {
  readonly code: string;
  readonly status: number;
  readonly correlationId: string | null;

  constructor(params: {
    message: string;
    code?: string;
    status?: number;
    correlationId?: string | null;
  }) {
    super(params.message);
    this.name = 'DeveloperCloudError';
    this.code = params.code ?? 'SDK_ERROR';
    this.status = params.status ?? 0;
    this.correlationId = params.correlationId ?? null;
  }
}
