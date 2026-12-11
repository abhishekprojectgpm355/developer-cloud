const RESOURCE_SERVICES: Readonly<Record<string, string>> = {
  POSTGRESQL: 'databases',
  OBJECT_STORAGE: 'storage',
  CONTAINER_APP: 'containers',
  STATIC_SITE: 'static-hosting',
  APP_AUTH: 'auth',
  MESSAGE_QUEUE: 'queues',
  SCHEDULED_JOB: 'schedules',
  WORKER: 'containers',
  SECRET: 'secrets',
  CACHE_INSTANCE: 'cache',
};

export function getResourceServicePath(type: string): string | null {
  return Object.hasOwn(RESOURCE_SERVICES, type) ? `/dashboard/${RESOURCE_SERVICES[type]}` : null;
}
