import { Controller, Get } from '@nestjs/common';
import { DEVELOPER_API_SCOPES } from './api-key-scopes';

@Controller('openapi.json')
export class OpenApiController {
  @Get()
  getSpec() {
    return {
      openapi: '3.1.0',
      info: {
        title: 'Developer Cloud Control-Plane API',
        version: '1.0.0-local',
        description:
          'Public workspace-scoped developer API for Developer Cloud (local development mode). Administrative endpoints (/api/v1/admin/*) and destructive/secret-reveal endpoints are session-only and excluded from API key access.',
      },
      servers: [{ url: 'http://127.0.0.1:3000/api/v1', description: 'Local Development' }],
      components: {
        securitySchemes: {
          BearerApiKey: {
            type: 'http',
            scheme: 'bearer',
            description: 'Workspace-scoped Developer API key (dcloud_live_<keyId>_<secret>).',
          },
          SessionCookie: {
            type: 'apiKey',
            in: 'cookie',
            name: 'better-auth.session_token',
            description: 'Browser Better Auth session cookie.',
          },
        },
        schemas: {
          ScopeList: {
            type: 'array',
            items: { type: 'string', enum: DEVELOPER_API_SCOPES.map((s) => s.scope) },
          },
        },
      },
      security: [{ BearerApiKey: [] }],
      paths: {
        '/whoami': {
          get: {
            summary: 'Inspect current authenticated principal (SESSION or API_KEY)',
            responses: { '200': { description: 'Principal metadata' }, '401': { description: 'Unauthorized' } },
          },
        },
        '/workspaces': {
          get: {
            summary: 'List accessible workspaces',
            responses: { '200': { description: 'Workspace list' } },
          },
        },
        '/workspaces/{workspaceId}/projects': {
          get: { summary: 'List workspace projects', responses: { '200': { description: 'Projects' } } },
        },
        '/workspaces/{workspaceId}/quotas': {
          get: { summary: 'Get workspace quotas and entitlement summary', responses: { '200': { description: 'Quotas' } } },
        },
        '/workspaces/{workspaceId}/resources': {
          get: { summary: 'List workspace resources', responses: { '200': { description: 'Resources' } } },
        },
        '/workspaces/{workspaceId}/operations/{operationId}': {
          get: { summary: 'Get provisioning operation status', responses: { '200': { description: 'Operation' } } },
        },
        '/workspaces/{workspaceId}/storage/buckets': {
          get: { summary: 'List storage buckets', responses: { '200': { description: 'Buckets' } } },
          post: { summary: 'Create storage bucket (async provisioning)', responses: { '202': { description: 'Accepted' } } },
        },
        '/workspaces/{workspaceId}/storage/buckets/{bucketId}/objects': {
          get: { summary: 'List objects in bucket', responses: { '200': { description: 'Objects' } } },
        },
        '/workspaces/{workspaceId}/databases': {
          get: { summary: 'List PostgreSQL databases', responses: { '200': { description: 'Databases' } } },
          post: { summary: 'Create PostgreSQL database (async provisioning)', responses: { '202': { description: 'Accepted' } } },
        },
        '/workspaces/{workspaceId}/app-auth': {
          get: { summary: 'List Keycloak OIDC instances', responses: { '200': { description: 'Auth instances' } } },
          post: { summary: 'Create Keycloak OIDC instance', responses: { '202': { description: 'Accepted' } } },
        },
        '/workspaces/{workspaceId}/static-sites': {
          get: { summary: 'List static websites', responses: { '200': { description: 'Static sites' } } },
          post: { summary: 'Create static website', responses: { '202': { description: 'Accepted' } } },
        },
        '/workspaces/{workspaceId}/static-sites/{siteId}/deployments/upload': {
          post: { summary: 'Upload and publish static ZIP bundle', responses: { '201': { description: 'Deployed' } } },
        },
        '/workspaces/{workspaceId}/static-sites/{siteId}/deployments/{deploymentId}/activate': {
          post: { summary: 'Activate / roll back static deployment', responses: { '200': { description: 'Activated' } } },
        },
        '/workspaces/{workspaceId}/container-apps': {
          get: { summary: 'List container applications', responses: { '200': { description: 'Container apps' } } },
          post: { summary: 'Create container application (approved image)', responses: { '202': { description: 'Accepted' } } },
        },
        '/workspaces/{workspaceId}/container-apps/{appId}/deployments': {
          post: { summary: 'Deploy new approved container image version', responses: { '201': { description: 'Deployed' } } },
        },
        '/workspaces/{workspaceId}/container-apps/{appId}/start': {
          post: { summary: 'Start container application', responses: { '200': { description: 'Started' } } },
        },
        '/workspaces/{workspaceId}/container-apps/{appId}/stop': {
          post: { summary: 'Stop container application', responses: { '200': { description: 'Stopped' } } },
        },
        '/workspaces/{workspaceId}/container-apps/{appId}/restart': {
          post: { summary: 'Restart container application', responses: { '200': { description: 'Restarted' } } },
        },
        '/workspaces/{workspaceId}/container-apps/{appId}/logs': {
          get: { summary: 'Read bounded container logs', responses: { '200': { description: 'Log lines' } } },
        },
        '/workspaces/{workspaceId}/container-apps/{appId}/stats': {
          get: { summary: 'Read container CPU/memory/PIDs stats', responses: { '200': { description: 'Stats' } } },
        },
      },
    };
  }
}
