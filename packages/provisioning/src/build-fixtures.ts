export interface TrustedBuildFixture {
  readonly key: string;
  readonly name: string;
  readonly description: string;
  readonly baseImageKey: string;
  readonly baseImageReference: string;
  readonly containerPort: number;
  readonly healthCheckPath: string;
  readonly dockerfileTemplate: string;
}

export const TRUSTED_BUILD_FIXTURES: readonly TrustedBuildFixture[] = [
  {
    key: 'static-nginx-alpine',
    name: 'Trusted Static Web (Nginx Unprivileged 1.27)',
    description:
      'Copies validated static assets (index.html + assets) into pinned nginxinc/nginx-unprivileged:1.27-alpine. Arbitrary Dockerfiles remain disabled.',
    baseImageKey: 'nginx-unprivileged',
    baseImageReference:
      'nginxinc/nginx-unprivileged:1.27.4-alpine@sha256:62a904036bfc0e4a4f2b556e34cbf17bc136b47fde8cdb4628762725f48c5782',
    containerPort: 8080,
    healthCheckPath: '/',
    dockerfileTemplate: [
      'FROM nginxinc/nginx-unprivileged:1.27.4-alpine@sha256:62a904036bfc0e4a4f2b556e34cbf17bc136b47fde8cdb4628762725f48c5782',
      'COPY --chown=101:101 . /usr/share/nginx/html/',
      'EXPOSE 8080',
    ].join('\n'),
  },
];

export const OWNER_DOCKERFILE_PACKAGE_KEY = 'owner-trusted-dockerfile';

export function getTrustedBuildFixture(key: string): TrustedBuildFixture | undefined {
  return TRUSTED_BUILD_FIXTURES.find((f) => f.key === key);
}

export interface ValidatedDockerfileResult {
  dockerfilePath: string;
  baseImage: string;
  userDirective: string | null;
  exposedPort: number | null;
}

export function validateTrustedDockerfileContent(
  dockerfilePath: string,
  content: string,
): ValidatedDockerfileResult {
  if (!content || content.length > 65_536) {
    throw new Error('Dockerfile is empty or exceeds 64 KiB limit.');
  }
  if (content.includes('\0')) {
    throw new Error('Dockerfile contains invalid null bytes.');
  }
  const lines = content.split(/\r?\n/);
  let baseImage: string | null = null;
  let userDirective: string | null = null;
  let exposedPort: number | null = null;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    if (/--privileged/i.test(line) || /docker\.sock/i.test(line) || /--network\s*=\s*host/i.test(line)) {
      throw new Error(`Dockerfile contains forbidden privileged or host-socket directive: "${line.slice(0, 80)}"`);
    }

    const fromMatch = line.match(/^FROM\s+([^\s]+)/i);
    if (fromMatch && !baseImage) {
      baseImage = fromMatch[1]!;
      if (/:latest(?:@|$)/i.test(baseImage)) {
        throw new Error('Dockerfile FROM instruction must use a pinned version/digest tag, not :latest.');
      }
    }

    const userMatch = line.match(/^USER\s+([^\s]+)/i);
    if (userMatch) {
      userDirective = userMatch[1]!;
    }

    const exposeMatch = line.match(/^EXPOSE\s+(\d{1,5})/i);
    if (exposeMatch) {
      const p = Number(exposeMatch[1]);
      if (Number.isInteger(p) && p >= 1 && p <= 65535) {
        exposedPort = p;
      }
    }
  }

  if (!baseImage) {
    throw new Error('Dockerfile must contain a valid FROM instruction.');
  }

  if (!userDirective || userDirective === '0' || userDirective === 'root' || /^0:|^root:/i.test(userDirective)) {
    throw new Error('Dockerfile must specify a non-root USER instruction (e.g. USER 1000:1000 or USER node).');
  }

  return {
    dockerfilePath,
    baseImage,
    userDirective,
    exposedPort,
  };
}
