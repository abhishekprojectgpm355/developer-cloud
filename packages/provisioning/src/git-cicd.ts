import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { promisify } from 'node:util';
import { buildSafeZipArchive } from './zip-builder';

const execFileAsync = promisify(execFile);

export type GitProviderType = 'LOCAL_MANAGED_GIT';

export interface GitCommitSummary {
  sha: string;
  shortSha: string;
  author: string;
  date: string;
  message: string;
}

export interface GitBranchSummary {
  name: string;
  commitSha: string;
  isDefault: boolean;
}

export interface GitRepoTreeEntry {
  path: string;
  type: 'blob' | 'tree';
  sizeBytes?: number;
}

export interface GitProvider {
  readonly providerType: GitProviderType;
  initManagedRepository(opts: {
    workspaceId: string;
    repoId: string;
    repoSlug: string;
    templateKey: string;
    defaultBranch?: string;
  }): Promise<{
    storagePath: string;
    defaultBranch: string;
    headCommitSha: string;
    headCommitMessage: string;
  }>;
  listBranches(storagePath: string, defaultBranch: string): Promise<GitBranchSummary[]>;
  listCommits(storagePath: string, branch: string, limit?: number): Promise<GitCommitSummary[]>;
  listFiles(storagePath: string, ref: string): Promise<GitRepoTreeEntry[]>;
  readFile(storagePath: string, ref: string, filePath: string): Promise<string>;
}

export const TRUSTED_PIPELINE_STAGES = [
  { stageOrder: 1, stageKey: 'VALIDATE_SOURCE', label: 'Validate Managed Git Source' },
  { stageOrder: 2, stageKey: 'VALIDATE_TEMPLATE', label: 'Verify Approved Template Integrity' },
  { stageOrder: 3, stageKey: 'BUILD_TRUSTED_FRONTEND', label: 'Build Trusted Static Fixture' },
  { stageOrder: 4, stageKey: 'VALIDATE_ARTIFACT', label: 'Compute & Verify Artifact SHA-256' },
  { stageOrder: 5, stageKey: 'DEPLOY_STATIC_ARTIFACT', label: 'Deploy to Static Hosting' },
  { stageOrder: 6, stageKey: 'VERIFY_DEPLOYMENT', label: 'Verify Live Deployment Health' },
] as const;

export const EXTERNAL_GIT_PROVIDERS_STATUS = [
  { provider: 'GITEA', configured: false, enabled: false, reason: 'Disabled due to local host RAM constraints (~1.02 GiB free RAM)' },
  { provider: 'WOODPECKER_CI', configured: false, enabled: false, reason: 'Disabled due to local host RAM constraints (~1.02 GiB free RAM)' },
  { provider: 'GITHUB', configured: false, enabled: false, reason: 'External OAuth/webhooks not configured in local sandbox' },
  { provider: 'GITLAB', configured: false, enabled: false, reason: 'External OAuth/webhooks not configured in local sandbox' },
] as const;

export function getManagedGitRoot(): string {
  return path.resolve(process.env['MANAGED_GIT_ROOT'] ?? path.join(process.cwd(), '.data', 'git-repos'));
}

export function resolveSafeRepoPath(workspaceId: string, repoId: string): string {
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(workspaceId) || !/^[a-zA-Z0-9_-]{4,64}$/.test(repoId)) {
    throw new Error('Invalid workspace or repository identifier');
  }
  const root = getManagedGitRoot();
  const target = path.resolve(root, workspaceId, repoId);
  if (!target.startsWith(root + path.sep)) {
    throw new Error('Path traversal rejected');
  }
  return target;
}

export function validateExternalGitUrl(rawUrl: string): { valid: boolean; reason?: string } {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { valid: false, reason: 'Invalid URL format' };
  }
  if (parsed.protocol !== 'https:') {
    return { valid: false, reason: 'Only HTTPS external Git URLs are permitted' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    /^10\./.test(host) ||
    /^192\.168\./.test(host) ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    /^169\.254\./.test(host)
  ) {
    return { valid: false, reason: 'Private, loopback, and link-local hosts are blocked' };
  }
  return { valid: true };
}

function getSafeGitEnv(): NodeJS.ProcessEnv {
  return {
    PATH: process.env['PATH'] ?? '',
    SYSTEMROOT: process.env['SYSTEMROOT'] ?? '',
    GIT_TERMINAL_PROMPT: '0',
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_CONFIG_GLOBAL: process.platform === 'win32' ? 'NUL' : '/dev/null',
  };
}

async function runGitRaw(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync(
    'git',
    [
      '-c',
      'core.hooksPath=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'),
      '-c',
      'core.symlinks=false',
      '-c',
      'core.autocrlf=false',
      ...args,
    ],
    {
      cwd,
      env: getSafeGitEnv(),
      timeout: 15000,
      maxBuffer: 2 * 1024 * 1024,
    },
  );
  return stdout;
}

async function runGit(cwd: string, args: string[]): Promise<string> {
  return (await runGitRaw(cwd, args)).trim();
}

export interface PortfolioFixtureFiles {
  [relativePath: string]: string;
}

export function getTrustedPortfolioFixtureFiles(siteTitle: string): PortfolioFixtureFiles {
  const safeTitle = siteTitle.replace(/[<>&"']/g, '');
  return {
    'README.md': `# ${safeTitle}\n\nManaged by Developer Cloud Git & CI/CD (Trusted Portfolio Fixture).\n`,
    'index.html': `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${safeTitle}</title>
  <link rel="stylesheet" href="./styles.css" />
</head>
<body>
  <main class="card">
    <span class="badge">Developer Cloud CI/CD</span>
    <h1>${safeTitle}</h1>
    <p>Deployed via bounded trusted-fixture pipeline with SHA-256 artifact verification.</p>
  </main>
</body>
</html>
`,
    'styles.css': `body{margin:0;font-family:system-ui,-apple-system,sans-serif;background:#0f172a;color:#e2e8f0;display:grid;place-items:center;min-height:100vh}
.card{max-width:560px;padding:2rem;border-radius:14px;background:#1e293b;border:1px solid #334155;box-shadow:0 20px 50px rgba(0,0,0,.35)}
.badge{display:inline-block;padding:.25rem .6rem;border-radius:999px;background:#0ea5e9;color:#082f49;font-weight:700;font-size:.75rem;margin-bottom:.75rem}
h1{margin:.25rem 0 .75rem;font-size:1.75rem}
p{margin:0;color:#94a3b8;line-height:1.5}
`,
    'pipeline.manifest.json': JSON.stringify(
      {
        templateKey: 'portfolio-website',
        version: '1.0.0',
        runner: 'TRUSTED_FIXTURE_PIPELINE',
      },
      null,
      2,
    ) + '\n',
  };
}

export function computeFixtureTreeDigest(files: PortfolioFixtureFiles): string {
  const h = createHash('sha256');
  for (const key of Object.keys(files).sort()) {
    h.update(key);
    h.update('\0');
    h.update(files[key] ?? '');
    h.update('\0');
  }
  return h.digest('hex');
}

export class LocalManagedGitProvider implements GitProvider {
  readonly providerType = 'LOCAL_MANAGED_GIT' as const;

  async initManagedRepository(opts: {
    workspaceId: string;
    repoId: string;
    repoSlug: string;
    templateKey: string;
    defaultBranch?: string;
  }): Promise<{
    storagePath: string;
    defaultBranch: string;
    headCommitSha: string;
    headCommitMessage: string;
  }> {
    const defaultBranch = opts.defaultBranch ?? 'main';
    const storagePath = resolveSafeRepoPath(opts.workspaceId, opts.repoId);
    fs.mkdirSync(storagePath, { recursive: true });

    await runGit(storagePath, ['init', '-b', defaultBranch]);
    await runGit(storagePath, ['config', 'user.name', 'Developer Cloud Bot']);
    await runGit(storagePath, ['config', 'user.email', 'ci-bot@developer-cloud.local']);
    await runGit(storagePath, ['config', 'core.symlinks', 'false']);
    await runGit(storagePath, ['config', 'core.autocrlf', 'false']);

    const fixtureFiles = getTrustedPortfolioFixtureFiles(opts.repoSlug);
    for (const [relPath, content] of Object.entries(fixtureFiles)) {
      const fullPath = path.resolve(storagePath, relPath);
      if (!fullPath.startsWith(storagePath + path.sep)) {
        throw new Error('Invalid fixture file path');
      }
      fs.mkdirSync(path.dirname(fullPath), { recursive: true });
      fs.writeFileSync(fullPath, content, 'utf8');
    }

    const headCommitMessage = `chore: initialize ${opts.templateKey} trusted fixture`;
    await runGit(storagePath, ['add', '.']);
    await runGit(storagePath, ['commit', '--no-verify', '-m', headCommitMessage]);
    const headCommitSha = await runGit(storagePath, ['rev-parse', 'HEAD']);

    return {
      storagePath,
      defaultBranch,
      headCommitSha,
      headCommitMessage,
    };
  }

  async commitFileChange(opts: {
    storagePath: string;
    relPath: string;
    content: string;
    message: string;
  }): Promise<{ commitSha: string; message: string }> {
    const root = getManagedGitRoot();
    const resolvedRepo = path.resolve(opts.storagePath);
    if (!resolvedRepo.startsWith(root + path.sep)) {
      throw new Error('Repository path outside managed Git root');
    }
    const cleanRel = opts.relPath.replace(/\\/g, '/');
    const segments = cleanRel.split('/');
    if (segments.some((segment) =>
      !/^[a-zA-Z0-9._ -]+$/.test(segment) || /[. ]$/.test(segment) ||
      /^\.git(?:$|~)/i.test(segment) ||
      /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(segment),
    )) {
      throw new Error('Invalid repository file path');
    }
    const realRoot = fs.realpathSync(root);
    const realRepo = fs.realpathSync(resolvedRepo);
    if (!realRepo.startsWith(realRoot + path.sep) || fs.lstatSync(resolvedRepo).isSymbolicLink()) {
      throw new Error('Invalid managed repository location');
    }
    let target = realRepo;
    for (const [index, segment] of segments.entries()) {
      target = path.join(target, segment);
      const stat = fs.lstatSync(target, { throwIfNoEntry: false });
      const isFile = index === segments.length - 1;
      if (stat && (stat.isSymbolicLink() || (isFile ? !stat.isFile() || stat.nlink > 1 : !stat.isDirectory()))) {
        throw new Error('Linked or invalid repository path');
      }
      if (!stat && !isFile) fs.mkdirSync(target);
    }
    fs.writeFileSync(target, opts.content, 'utf8');
    await runGit(realRepo, ['--literal-pathspecs', 'add', '--', cleanRel]);
    await runGit(resolvedRepo, ['commit', '--no-verify', '-m', opts.message]);
    const commitSha = await runGit(resolvedRepo, ['rev-parse', 'HEAD']);
    return { commitSha, message: opts.message };
  }

  async listBranches(storagePath: string, defaultBranch: string): Promise<GitBranchSummary[]> {
    const out = await runGit(storagePath, ['for-each-ref', '--format=%(refname:short)|%(objectname)', 'refs/heads']);
    if (!out) return [];
    return out
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const [name, commitSha] = line.split('|');
        return {
          name: name ?? defaultBranch,
          commitSha: commitSha ?? '',
          isDefault: name === defaultBranch,
        };
      });
  }

  async listCommits(storagePath: string, branch: string, limit = 20): Promise<GitCommitSummary[]> {
    const safeLimit = Math.max(1, Math.min(limit, 50));
    if (branch.startsWith('-') || !/^[a-zA-Z0-9._/-]{1,64}$/.test(branch)) {
      throw new Error('Invalid branch name');
    }
    const out = await runGit(storagePath, [
      'log',
      branch,
      `-n`,
      String(safeLimit),
      '--pretty=format:%H|%h|%an|%aI|%s',
    ]);
    if (!out) return [];
    return out
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const [sha, shortSha, author, date, ...msgParts] = line.split('|');
        return {
          sha: sha ?? '',
          shortSha: shortSha ?? '',
          author: author ?? '',
          date: date ?? '',
          message: msgParts.join('|'),
        };
      });
  }

  async listFiles(storagePath: string, ref: string): Promise<GitRepoTreeEntry[]> {
    if (ref.startsWith('-') || !/^[a-zA-Z0-9._/-]{1,64}$/.test(ref)) {
      throw new Error('Invalid git ref');
    }
    const out = await runGit(storagePath, ['ls-tree', '-r', '-l', ref]);
    if (!out) return [];
    return out
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line): GitRepoTreeEntry | null => {
        const match = line.match(/^\d+\s+(blob|tree)\s+[0-9a-f]+\s+(\d+|-)\t(.+)$/);
        if (!match) return null;
        return {
          type: match[1] as 'blob' | 'tree',
          sizeBytes: match[2] === '-' ? undefined : Number(match[2]),
          path: match[3] ?? '',
        };
      })
      .filter((x): x is GitRepoTreeEntry => x !== null);
  }

  async readFile(storagePath: string, ref: string, filePath: string): Promise<string> {
    if (ref.startsWith('-') || !/^[a-zA-Z0-9._/-]{1,64}$/.test(ref)) {
      throw new Error('Invalid git ref');
    }
    const cleanPath = filePath.replace(/\\/g, '/').replace(/^\/+/, '');
    if (!cleanPath || cleanPath.includes('..')) {
      throw new Error('Invalid file path');
    }
    return runGitRaw(storagePath, ['show', `${ref}:${cleanPath}`]);
  }

  async resolveCommit(storagePath: string, ref: string): Promise<GitCommitSummary> {
    if (ref.startsWith('-') || !/^[a-zA-Z0-9._/-]{1,64}$/.test(ref)) {
      throw new Error('Invalid git ref');
    }
    const line = await runGit(storagePath, [
      'log',
      ref,
      '-n',
      '1',
      '--pretty=format:%H|%h|%an|%aI|%s',
    ]);
    if (!line) {
      throw new Error(`Unable to resolve git ref "${ref}"`);
    }
    const [sha, shortSha, author, date, ...msgParts] = line.split('|');
    if (!sha || !/^[0-9a-f]{40}$/i.test(sha)) {
      throw new Error(`Invalid commit SHA resolved for "${ref}"`);
    }
    return {
      sha: sha.toLowerCase(),
      shortSha: shortSha ?? sha.slice(0, 7),
      author: author ?? 'unknown',
      date: date ?? new Date().toISOString(),
      message: msgParts.join('|'),
    };
  }

  async exportCommitSourceToZip(
    storagePath: string,
    commitSha: string,
    sourceDir = '.',
  ): Promise<{ zipBuffer: Buffer; fileCount: number; sourceSha256: string }> {
    const root = getManagedGitRoot();
    const resolvedRepo = path.resolve(storagePath);
    if (!resolvedRepo.startsWith(root + path.sep)) {
      throw new Error('Repository path outside managed Git root');
    }
    if (!/^[0-9a-f]{40}$/i.test(commitSha)) {
      throw new Error('Immutable 40-char commit SHA required');
    }
    const cleanDir = sourceDir.trim().replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
    if (cleanDir.includes('..') || cleanDir.startsWith('.git')) {
      throw new Error('Invalid sourceDir path');
    }

    const treeTarget = cleanDir && cleanDir !== '.' ? `${commitSha}:${cleanDir}` : commitSha;
    const treeOut = await runGit(resolvedRepo, ['ls-tree', '-r', '-l', treeTarget]);
    if (!treeOut) {
      throw new Error(`No files found at "${cleanDir || '.'}" for commit ${commitSha.slice(0, 7)}`);
    }

    const entries: Array<{ path: string; content: Buffer }> = [];
    let totalBytes = 0;
    const MAX_FILES = 500;
    const MAX_BYTES = 10 * 1024 * 1024;

    for (const line of treeOut.split(/\r?\n/)) {
      if (!line) continue;
      const m = line.match(/^(\d+)\s+(blob|tree|commit)\s+[0-9a-f]+\s+(\d+|-)\t(.+)$/);
      if (!m) continue;
      const mode = m[1]!;
      const objType = m[2]!;
      const size = m[3] === '-' ? 0 : Number(m[3]);
      const relPath = m[4]!;

      if (mode === '120000' || objType === 'commit') {
        throw new Error(`Unsafe git entry rejected (symlink or submodule): ${relPath}`);
      }
      if (objType !== 'blob') continue;
      if (entries.length >= MAX_FILES) {
        throw new Error(`Source directory exceeds maximum ${MAX_FILES} files`);
      }
      totalBytes += size;
      if (totalBytes > MAX_BYTES) {
        throw new Error('Source directory exceeds 10 MiB limit');
      }

      const showSpec = cleanDir && cleanDir !== '.' ? `${commitSha}:${cleanDir}/${relPath}` : `${commitSha}:${relPath}`;
      const { stdout: fileBuf } = await execFileAsync(
        'git',
        [
          '-c',
          'core.hooksPath=' + (process.platform === 'win32' ? 'NUL' : '/dev/null'),
          '-c',
          'core.symlinks=false',
          'show',
          showSpec,
        ],
        {
          cwd: resolvedRepo,
          env: getSafeGitEnv(),
          encoding: 'buffer',
          timeout: 15000,
          maxBuffer: 10 * 1024 * 1024,
        },
      );
      entries.push({ path: relPath, content: fileBuf });
    }

    if (entries.length === 0) {
      throw new Error('No source files exported from commit');
    }
    const zipBuffer = buildSafeZipArchive(entries);
    const sourceSha256 = createHash('sha256').update(zipBuffer).digest('hex');
    return { zipBuffer, fileCount: entries.length, sourceSha256 };
  }
}
