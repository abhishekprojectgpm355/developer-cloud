export interface ServiceGuide {
  id: string;
  title: string;
  description: string;
  href: string;
  prerequisites: string[];
  steps: string[];
  verification: string;
  troubleshooting: { symptom: string; resolution: string }[];
  related?: string[];
  example?: { language: string; code: string };
}

export const serviceGuides: ServiceGuide[] = [
  {
    id: 'databases', title: 'PostgreSQL databases',
    description: 'Provision a database, connect an application, and verify a connection before running migrations.',
    href: '/dashboard/databases',
    prerequisites: ['Select a workspace with an active project and environment.', 'Use a member role that can provision databases. Install psql if you want to verify the connection from a terminal.'],
    steps: [
      'Open Databases in the console and create a database in the environment that will run your application.',
      'Wait for provisioning to finish. Open the database and use its connection details to configure your application.',
      'Store the connection string in a secret or private environment variable. Keep the application’s runtime database credentials separate from platform API keys.',
      'Run migrations from a client that can reach the database host. Start with a read-only query before applying schema changes.',
    ],
    verification: 'Run SELECT 1 in the SQL editor or from your application host. Check that the database name and user match the intended environment.',
    example: { language: 'sql', code: 'SELECT current_database(), current_user;\nSELECT 1 AS connection_ok;' },
    troubleshooting: [
      { symptom: 'Connection timed out', resolution: 'Verify that the database is ready and the client can reach the host and port shown in the connection details. Check from the same network as the application.' },
      { symptom: 'Password authentication failed', resolution: 'Check the selected database and user, then replace stale application credentials after a rotation.' },
    ],
    related: ['backups', 'secrets'],
  },
  {
    id: 'storage', title: 'Object storage',
    description: 'Create a private bucket, upload an object, and share it with an expiring link.',
    href: '/dashboard/storage',
    prerequisites: ['Select an active project and environment in a workspace where you can create buckets.', 'Use a small test file and confirm that the workspace has available storage quota.'],
    steps: [
      'Open Object Storage and choose New Bucket. Select the project and environment that will own the bucket.',
      'Open the new bucket and upload a small file in File Explorer. Note the object key, including any folder prefix.',
      'Download the object directly from the console. For temporary external access, create an expiring link from the bucket’s sharing controls.',
      'When integrating an app, scope storage access to the intended workspace and operation. Keep upload credentials on the server.',
    ],
    verification: 'Confirm the downloaded file matches the original. Open the share link in a browser session without console cookies and confirm that it accesses the intended object.',
    troubleshooting: [
      { symptom: 'The object is missing', resolution: 'Confirm the bucket, environment, and full object key. A folder prefix is part of the key.' },
      { symptom: 'Upload or share fails', resolution: 'Check storage quota and workspace permissions. For a shared URL, confirm the link is still valid and was generated for that object.' },
    ],
    related: ['secrets'],
  },
  {
    id: 'authentication', title: 'Application authentication',
    description: 'Connect an application to an OpenID Connect instance and test the sign-in callback.',
    href: '/dashboard/auth',
    prerequisites: ['Have a running application and know its exact callback URL.', 'Decide whether the client runs in a browser or on a server that can keep a client secret.'],
    steps: [
      'Create or open an authentication instance in the console. Copy the issuer and client ID from the integration details.',
      'Register the exact redirect URI for the environment. Use Authorization Code with PKCE for a public browser client, or configure a confidential client for a server-side flow.',
      'Configure the OIDC library with the issuer and client ID. If it needs a client secret, keep that value server-side.',
      'Start login from the application. Let the OIDC library validate the callback before establishing an application session.',
    ],
    verification: 'Sign in as a test user in a private browser window. Confirm that the callback returns to the intended application and a protected route recognizes the session.',
    troubleshooting: [
      { symptom: 'Redirect URI rejected', resolution: 'Compare the exact scheme, hostname, port, path, and trailing slash with the registered callback.' },
      { symptom: 'Discovery fails', resolution: 'Open the discovery URL shown for that instance from the application’s network and confirm it resolves to the configured issuer.' },
    ],
    related: ['domains', 'secrets'],
  },
  {
    id: 'hosting', title: 'Static and managed app hosting',
    description: 'Publish a static build or deploy a web application from a trusted repository or approved image.',
    href: '/dashboard/static-hosting',
    prerequisites: ['For static hosting, prepare a build directory containing index.html.', 'For a managed application, prepare a trusted source or approved image and identify the listening port and health check.'],
    steps: [
      'For a static site, create a website under Static Hosting. ZIP the contents of the build output so index.html is at the archive root.',
      'Upload the ZIP as a deployment. Activate the verified version if the console leaves it as a preview.',
      'For a managed app, open Applications or Container Hosting and select a supported deployment source. Configure the environment, port and secret bindings before deploying.',
      'Check deployment history. If a release fails, inspect its build or runtime logs before redeploying or rolling back.',
    ],
    verification: 'Open the active deployment URL. Check the home page and a client-side route for static sites, or exercise a health endpoint and an application route for web apps.',
    troubleshooting: [
      { symptom: 'Static site returns 404', resolution: 'Check that the deployment is active and index.html is at the ZIP root. For client-side routing, confirm SPA fallback is configured.' },
      { symptom: 'Application remains unhealthy', resolution: 'Check runtime logs, the configured port, and whether the health path returns a successful response. Verify any required secrets are bound.' },
    ],
    related: ['domains', 'observability'],
  },
  {
    id: 'background-services', title: 'Workers, cache, queues, and schedules',
    description: 'Process a background job and verify scheduled runs, with cache guidance for derived data.',
    href: '/dashboard/queues',
    prerequisites: ['Choose a workspace environment for the queue and worker.', 'Prepare a handler that can safely process the same job more than once.'],
    steps: [
      'Create a message queue and configure a worker to consume it using the supported service binding or API.',
      'Enqueue one uniquely identifiable test job. Observe the worker and confirm that it acknowledges the job after completing the work.',
      'Create a scheduled job targeting the queue. Review its cron expression and run history to confirm that triggers enqueue the expected jobs.',
      'Use the HTTP key-value cache for temporary results and set a suitable expiration. Keep durable state in a database.',
    ],
    verification: 'Trace a test job from queue to worker logs and completion. If a schedule is involved, find its run in Scheduled Jobs and match it to the queued work.',
    troubleshooting: [
      { symptom: 'Jobs stay queued', resolution: 'Check worker health and queue binding. Confirm the worker is polling the same workspace and environment.' },
      { symptom: 'The same job runs twice', resolution: 'Queue delivery is at least once. Add an idempotency check based on a durable job identifier before performing side effects.' },
    ],
    related: ['observability', 'secrets'],
  },
  {
    id: 'secrets', title: 'Secrets management',
    description: 'Bind a versioned credential to an application and rotate it with a verification step.',
    href: '/dashboard/secrets',
    prerequisites: ['Have access to the secret’s workspace and target workload.', 'Identify the environment variable or binding name the application expects.'],
    steps: [
      'Create the secret in Secrets Manager under the intended environment.',
      'Bind it to the target application or worker using the expected name, then deploy or restart the workload if required.',
      'For rotation, create the new credential at its source and add a new secret version. Update the binding if it points to a fixed version.',
      'Verify the application with the new credential before revoking the old one.',
    ],
    verification: 'Exercise the operation that uses the credential and check the workload logs for authentication errors. Verify via the operation result without printing secret values.',
    troubleshooting: [
      { symptom: 'The workload still uses an old value', resolution: 'Check the bound version and restart or redeploy with the updated binding.' },
      { symptom: 'The secret is unavailable', resolution: 'Check project and environment scope and confirm the runtime has the intended binding.' },
    ],
  },
  {
    id: 'domains', title: 'Domains and certificates',
    description: 'Open an assigned deployment URL or verify ownership of a custom domain.',
    href: '/dashboard/static-hosting',
    prerequisites: ['Have an active deployment. Custom domains require permission to edit DNS for the domain.', 'Public HTTPS requires public DNS and configured ingress with certificate support.'],
    steps: [
      'Start with the URL shown for the active deployment in the console.',
      'For a custom domain, add the hostname and copy the exact DNS TXT name and value from the verification instructions.',
      'Create the TXT record at your DNS provider. After it resolves, retry verification and follow the console’s routing instructions.',
      'Once public routing and certificate provisioning are configured, check HTTPS from the intended user network.',
    ],
    verification: 'Open the hostname and confirm that it serves the expected deployment. For public HTTPS, check that the certificate covers that hostname.',
    troubleshooting: [
      { symptom: 'A .devcloud.test URL does not resolve', resolution: 'This is a local preview hostname. Check local DNS or hosts configuration on the machine opening it and ensure it can reach the local ingress.' },
      { symptom: 'TXT verification remains pending', resolution: 'Check whether your DNS provider appended the zone suffix and confirm the TXT record is visible on the authoritative DNS servers.' },
    ],
    related: ['hosting'],
  },
  {
    id: 'backups', title: 'Backups and recovery',
    description: 'Create a database backup, verify its integrity, and practice an isolated restore.',
    href: '/dashboard/databases',
    prerequisites: ['Select a ready database and a role permitted to create and restore backups.', 'Ensure the workspace has capacity for a separate restore target.'],
    steps: [
      'Open the database’s Backups tab and create a manual backup or review a scheduled one.',
      'Wait for the backup to complete, then verify the artifact using the available integrity check.',
      'Restore into an isolated database. Validate the restored data before changing any application connection string.',
      'Record the backup time and restore result. Local backups share the platform host’s failure risk unless offsite storage is configured.',
    ],
    verification: 'Connect to the isolated target. Check expected tables, representative row counts and application queries against the backup’s recovery point.',
    troubleshooting: [
      { symptom: 'Integrity check fails', resolution: 'Keep the failed artifact for diagnosis and attempt recovery with a different verified backup. Review backup job logs and storage availability.' },
      { symptom: 'Restore remains pending or fails', resolution: 'Check the operation status, target quota and backup artifact availability before retrying.' },
    ],
    related: ['databases', 'observability'],
  },
  {
    id: 'observability', title: 'Logs, metrics, and alerts',
    description: 'Use resource health, deployment logs, and time-series metrics to diagnose workload failures.',
    href: '/dashboard/observability',
    prerequisites: ['Have a workload producing recent traffic or jobs.', 'Select the workspace that owns the resource you want to inspect.'],
    steps: [
      'Open Monitoring and check the resource health summary. Narrow the time range around the issue.',
      'Open the affected resource and its deployment or runtime logs. Match errors to the deployment time or request identifier when available.',
      'Check CPU, memory and request samples for the same interval. Compare the resource before and after a deployment or configuration change.',
      'Review workspace alert rules and incidents. For platform-level checks, open the public Status page.',
    ],
    verification: 'Send a test request or job, then confirm the workload reports healthy and its logs or metrics reflect activity in the selected interval.',
    troubleshooting: [
      { symptom: 'No logs or metrics appear', resolution: 'Confirm the time range, workspace and resource. Check that the workload is running and generate a test request or job.' },
      { symptom: 'Errors begin after a deployment', resolution: 'Compare the new deployment’s health checks, configuration and logs with the previous version before deciding whether to roll back.' },
    ],
    related: ['hosting', 'background-services'],
  },
];
