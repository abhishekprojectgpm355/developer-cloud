import { BadRequestException } from '@nestjs/common';

/** Keep resource identifiers in one Keycloak admin API path segment. */
export function keycloakUserSegment(id: string): string {
  if (typeof id !== 'string' || !/^[a-z0-9._:-]{1,256}$/i.test(id) || id === '.' || id === '..') {
    throw new BadRequestException('Invalid Keycloak user identifier.');
  }
  return encodeURIComponent(id);
}
