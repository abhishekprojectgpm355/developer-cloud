import { strict as assert } from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  computeFixtureTreeDigest,
  getTrustedPortfolioFixtureFiles,
  LocalManagedGitProvider,
  resolveSafeRepoPath,
  validateExternalGitUrl,
} from '@cloud/provisioning';
import { resolveApiKeyRoutePolicy } from '../api-keys/api-key-scopes';

async function runTests() {
  // 1. Safe repo path traversal rejection
  assert.throws(() => resolveSafeRepoPath('../evil', 'repo1'), /Invalid workspace or repository identifier/);
  assert.throws(() => resolveSafeRepoPath('ws1234', '../evil'), /Invalid workspace or repository identifier/);

  // 2. External Git URL SSRF & protocol validation
  assert.equal(validateExternalGitUrl('http://github.com/a/b.git').valid, false);
  assert.equal(validateExternalGitUrl('https://127.0.0.1/a/b.git').valid, false);
  assert.equal(validateExternalGitUrl('https://169.254.169.254/latest').valid, false);
  assert.equal(validateExternalGitUrl('https://10.0.0.5/repo.git').valid, false);
  assert.equal(validateExternalGitUrl('https://github.com/example/portfolio.git').valid, true);

  // 3. API Key scope policies for repositories & pipelines
  assert.equal(
    resolveApiKeyRoutePolicy('GET', '/api/v1/workspaces/ws1/repositories').requiredScope,
    'repos:read',
  );
  assert.equal(
    resolveApiKeyRoutePolicy('POST', '/api/v1/workspaces/ws1/repositories').requiredScope,
    'repos:write',
  );
  assert.equal(
    resolveApiKeyRoutePolicy('DELETE', '/api/v1/workspaces/ws1/repositories/r1').sessionOnly,
    true,
  );
  assert.equal(
    resolveApiKeyRoutePolicy('GET', '/api/v1/workspaces/ws1/pipelines').requiredScope,
    'pipelines:read',
  );
  assert.equal(
    resolveApiKeyRoutePolicy('POST', '/api/v1/workspaces/ws1/pipelines/p1/runs').requiredScope,
    'pipelines:trigger',
  );
  assert.equal(
    resolveApiKeyRoutePolicy('POST', '/api/v1/workspaces/ws1/pipelines/runs/r1/approvals/a1').sessionOnly,
    true,
  );

  // 4. LocalManagedGitProvider init, branch/commit listing, file read, and fixture digest check
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'devcloud-git-test-'));
  process.env['MANAGED_GIT_ROOT'] = tmpRoot;
  try {
    const git = new LocalManagedGitProvider();
    const init = await git.initManagedRepository({
      workspaceId: 'ws_test_01',
      repoId: 'repo_test_01',
      repoSlug: 'portfolio-test',
      templateKey: 'portfolio-website',
      defaultBranch: 'main',
    });
    assert.ok(init.headCommitSha.length >= 40);
    const branches = await git.listBranches(init.storagePath, 'main');
    assert.equal(branches.length, 1);
    assert.equal(branches[0]?.name, 'main');

    const commits = await git.listCommits(init.storagePath, 'main');
    assert.equal(commits.length, 1);

    const expected = getTrustedPortfolioFixtureFiles('portfolio-test');
    const files = await git.listFiles(init.storagePath, init.headCommitSha);
    const actual: Record<string, string> = {};
    for (const f of files) {
      if (f.type === 'blob') {
        actual[f.path] = await git.readFile(init.storagePath, init.headCommitSha, f.path);
      }
    }
    assert.equal(computeFixtureTreeDigest(actual), computeFixtureTreeDigest(expected));

    // Modify a file -> digest mismatch detects untrusted customer modification
    const mod = await git.commitFileChange({
      storagePath: init.storagePath,
      relPath: 'index.html',
      content: '<h1>Modified by customer</h1>',
      message: 'feat: custom edit',
    });
    actual['index.html'] = await git.readFile(init.storagePath, mod.commitSha, 'index.html');
    assert.notEqual(computeFixtureTreeDigest(actual), computeFixtureTreeDigest(expected));
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    delete process.env['MANAGED_GIT_ROOT'];
  }

  console.log('Sprint 21 Git & CI/CD tests passed.');
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
