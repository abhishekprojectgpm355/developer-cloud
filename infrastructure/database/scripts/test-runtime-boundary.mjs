import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import {
  buildRuntimeManifests,
  stageAllowedDistFiles,
  assertPathContainment,
  resolveTrustedRoot,
  isPathInside,
  validateRuntimeArtifact,
  scanArtifactForSecrets,
  toCanonicalIdentity,
  REVIEWED_FALSE_POSITIVE_EXCEPTIONS,
} from './build-runtime-boundary.mjs';

const ROOT = path.resolve('d:\\developer-cloud');

function makeSyntheticArtifact(baseDir) {
  const reqFiles = [
    'apps/api/dist/main.js',
    'apps/api/dist/app.module.js',
    'apps/api/dist/health.controller.js',
    'apps/api/dist/database/database.module.js',
    'apps/api/dist/database/database.service.js',
    'packages/database/dist/index.js',
    'packages/database/dist/client.js',
    'packages/database/dist/config.js',
    'packages/database/dist/index.d.ts',
    'packages/database/dist/client.d.ts',
    'packages/database/dist/config.d.ts',
    'packages/database/dist/generated/prisma/client.js',
    'packages/database/node_modules/@prisma/client/runtime/client.js',
    'packages/database/node_modules/@prisma/client/runtime/query_compiler_fast_bg.postgresql.js',
    'packages/database/node_modules/@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js',
    'packages/database/node_modules/@prisma/adapter-pg/package.json',
    'packages/database/node_modules/pg/package.json',
  ];
  for (const rel of reqFiles) {
    const full = path.join(baseDir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, '// synthetic\n', 'utf8');
  }
}

test('1. deterministic manifest generation produces identical hashes', () => {
  const tmpA = fs.mkdtempSync(path.join(ROOT, 'infrastructure/security/reports/rt-test-a-'));
  const tmpB = fs.mkdtempSync(path.join(ROOT, 'infrastructure/security/reports/rt-test-b-'));
  try {
    const a = buildRuntimeManifests(ROOT, tmpA);
    const b = buildRuntimeManifests(ROOT, tmpB);
    assert.deepEqual(a, b);
  } finally {
    fs.rmSync(tmpA, { recursive: true, force: true });
    fs.rmSync(tmpB, { recursive: true, force: true });
  }
});

test('2 & 3. runtime manifests sync production dependencies and exclude dev/migration tooling', () => {
  const tmp = fs.mkdtempSync(path.join(ROOT, 'infrastructure/security/reports/rt-test-sync-'));
  try {
    buildRuntimeManifests(ROOT, tmp);
    const srcApi = JSON.parse(fs.readFileSync(path.join(ROOT, 'apps/api/package.json'), 'utf8'));
    const srcDb = JSON.parse(fs.readFileSync(path.join(ROOT, 'packages/database/package.json'), 'utf8'));
    const rtRoot = JSON.parse(fs.readFileSync(path.join(tmp, 'package.json'), 'utf8'));
    const rtApi = JSON.parse(fs.readFileSync(path.join(tmp, 'apps/api/package.json'), 'utf8'));
    const rtDb = JSON.parse(fs.readFileSync(path.join(tmp, 'packages/database/package.json'), 'utf8'));

    assert.deepEqual(rtApi.dependencies, srcApi.dependencies);
    assert.deepEqual(rtDb.dependencies, srcDb.dependencies);
    assert.equal(rtApi.devDependencies, undefined);
    assert.equal(rtDb.devDependencies, undefined);
    assert.equal(rtRoot.devDependencies, undefined);
    assert.equal(rtDb.dependencies.prisma, undefined);
    assert.equal(rtDb.dependencies['@cloud/database-migrations'], undefined);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('5. path containment rejects output directory escaping root', () => {
  assert.throws(
    () => buildRuntimeManifests(ROOT, path.join(os.tmpdir(), 'outside-root')),
    /Output directory escapes root/
  );
});

test('Test A (4): unexpected application file rejected & dist/tests excluded', () => {
  const fakeRoot = fs.mkdtempSync(path.join(ROOT, 'infrastructure/security/reports/rt-test-allow-'));
  const fakeOut = path.join(fakeRoot, 'out');
  try {
    makeSyntheticArtifact(fakeRoot);
    fs.mkdirSync(path.join(fakeRoot, 'apps/api/dist/tests'), { recursive: true });
    fs.writeFileSync(path.join(fakeRoot, 'apps/api/dist/tests/health.test.js'), '// test', 'utf8');
    fs.writeFileSync(path.join(fakeRoot, 'apps/api/dist/unexpected.js'), '// rogue', 'utf8');

    assert.throws(() => stageAllowedDistFiles(fakeRoot, fakeOut), /Unexpected application file/);

    fs.rmSync(path.join(fakeRoot, 'apps/api/dist/unexpected.js'));
    const res = stageAllowedDistFiles(fakeRoot, fakeOut);
    assert.ok(res.excluded.includes('apps/api/dist/tests/health.test.js'));
    assert.equal(fs.existsSync(path.join(fakeOut, 'apps/api/dist/tests/health.test.js')), false);
  } finally {
    fs.rmSync(fakeRoot, { recursive: true, force: true });
  }
});

test('Test B (6): external junction rejected', () => {
  const tmp = fs.mkdtempSync(path.join(ROOT, 'infrastructure/security/reports/rt-test-link-'));
  const extTarget = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-ext-target-'));
  try {
    const linkPath = path.join(tmp, 'external-junction');
    fs.symlinkSync(extTarget, linkPath, 'junction');
    assert.throws(
      () => assertPathContainment(tmp, linkPath, { allowInternalLinks: true }),
      /escapes runtime boundary/
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(extTarget, { recursive: true, force: true });
  }
});

test('Test C (7): missing required Prisma query compiler / WASM asset rejected', () => {
  const tmp = fs.mkdtempSync(path.join(ROOT, 'infrastructure/security/reports/rt-test-wasm-'));
  try {
    makeSyntheticArtifact(tmp);
    assert.equal(validateRuntimeArtifact(tmp).ok, true);

    fs.rmSync(path.join(tmp, 'packages/database/node_modules/@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js'));
    assert.throws(() => validateRuntimeArtifact(tmp), /Missing required runtime asset/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Test D (8): secret exclusion rejects .env files, private keys, and credential URLs', () => {
  const tmp = fs.mkdtempSync(path.join(ROOT, 'infrastructure/security/reports/rt-test-sec-'));
  try {
    makeSyntheticArtifact(tmp);
    fs.writeFileSync(path.join(tmp, '.env'), 'POSTGRES_PASSWORD=canary\n', 'utf8');
    assert.throws(() => scanArtifactForSecrets(tmp), /Forbidden environment file/);
    fs.rmSync(path.join(tmp, '.env'));

    fs.writeFileSync(
      path.join(tmp, 'apps/api/dist/leak.js'),
      'const u = "postgresql://cloud_app:canary_secret_123@127.0.0.1:5432/developer_cloud";\n',
      'utf8'
    );
    assert.throws(() => scanArtifactForSecrets(tmp), /Secret pattern matched/);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('R5-A-R5-R1 containment regression suite (14 assertions)', () => {
  const base = fs.mkdtempSync(path.join(ROOT, 'infrastructure/security/reports/rt-test-cont-'));
  const rootDir = path.join(base, 'art');
  const siblingDir = path.join(base, 'art-sibling');
  const extDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-ext-'));
  try {
    makeSyntheticArtifact(rootDir);
    fs.mkdirSync(siblingDir, { recursive: true });
    fs.writeFileSync(path.join(siblingDir, 'evil.js'), '// evil', 'utf8');
    fs.writeFileSync(path.join(extDir, 'ext.js'), '// ext', 'utf8');

    // 1. Normal internal file accepted
    assert.ok(assertPathContainment(rootDir, 'apps/api/dist/main.js', { allowInternalLinks: false }).realTarget);

    // 2 & 3. Legitimate internal dependency junction accepted
    const storePg = path.join(rootDir, 'node_modules/.pnpm/pg/node_modules/pg');
    fs.mkdirSync(storePg, { recursive: true });
    fs.writeFileSync(path.join(storePg, 'index.js'), '// pg', 'utf8');
    const internalJunc = path.join(rootDir, 'packages/database/node_modules/pg-internal');
    fs.symlinkSync(storePg, internalJunc, 'junction');
    assert.equal(assertPathContainment(rootDir, internalJunc, { allowInternalLinks: true }).isLink, true);

    // 4 & 5. External junction rejected
    const extJunc = path.join(rootDir, 'packages/database/node_modules/pg-ext');
    fs.symlinkSync(extDir, extJunc, 'junction');
    assert.throws(() => assertPathContainment(rootDir, extJunc, { allowInternalLinks: true }), /escapes runtime boundary/);

    // 6. Broken link rejected
    const brokenTarget = path.join(rootDir, 'node_modules/nonexistent-target');
    const brokenJunc = path.join(rootDir, 'packages/database/node_modules/pg-broken');
    fs.symlinkSync(brokenTarget, brokenJunc, 'junction');
    assert.throws(() => assertPathContainment(rootDir, brokenJunc, { allowInternalLinks: true }));

    // 7. Sibling directory with matching root-name prefix rejected
    assert.equal(isPathInside(rootDir, path.join(siblingDir, 'evil.js')), false);
    assert.throws(() => assertPathContainment(rootDir, '../art-sibling/evil.js'), /escapes runtime boundary/);

    // 8. Parent traversal outside root rejected
    assert.throws(() => assertPathContainment(rootDir, '../../outside.js'), /escapes runtime boundary/);

    // 9. Different-drive / absolute escape rejected
    assert.equal(isPathInside('D:\\artifact', 'E:\\other\\file.js'), false);

    // 10. Circular link safely rejected without infinite recursion
    const cycParent = path.join(rootDir, 'node_modules/cyc');
    fs.mkdirSync(cycParent, { recursive: true });
    fs.symlinkSync(path.join(rootDir, 'node_modules'), path.join(cycParent, 'loop'), 'junction');
    fs.rmSync(extJunc, { recursive: true, force: true });
    fs.rmSync(brokenJunc, { recursive: true, force: true });
    assert.throws(() => scanArtifactForSecrets(rootDir), /Circular link detected/);
    fs.rmSync(path.join(cycParent, 'loop'), { recursive: true, force: true });

    // 11. Intermediate-directory link escape rejected
    const interLink = path.join(rootDir, 'node_modules/inter-escape');
    fs.symlinkSync(extDir, interLink, 'junction');
    assert.throws(() => assertPathContainment(rootDir, path.join(interLink, 'ext.js'), { allowInternalLinks: true }), /escapes runtime boundary/);
    fs.rmSync(interLink, { recursive: true, force: true });

    // 12. Unexpected root redirection rejected
    const redirRoot = path.join(base, 'redir-root');
    fs.symlinkSync(rootDir, redirRoot, 'junction');
    assert.throws(() => resolveTrustedRoot(redirRoot, rootDir), /Unexpected root redirection/);

    // 13. Filesystem resolution error fails closed
    assert.throws(() => assertPathContainment(rootDir, 'does/not/exist.js'));

    // 14. Application-owned dist link rejected under strict policy
    const appDistLink = path.join(rootDir, 'apps/api/dist/linked-dir');
    fs.symlinkSync(storePg, appDistLink, 'junction');
    assert.throws(() => assertPathContainment(rootDir, appDistLink, { allowInternalLinks: false }), /External or symbolic link forbidden/);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
    fs.rmSync(extDir, { recursive: true, force: true });
  }
});

test('R5-A-R5-R2 secret-scanner regression suite (SS-01 through SS-16)', () => {
  const tmp = fs.mkdtempSync(path.join(ROOT, 'infrastructure/security/reports/rt-test-ss-'));
  const sha = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex').toUpperCase();
  const cfgRel = 'packages/database/dist/config.js';
  const cfgPath = path.join(tmp, cfgRel);
  const validTpl = 'return `postgresql://${encodedUser}:${encodedPassword}@${host}`;';
  const validHash = sha(validTpl);
  const customEx = [
    {
      ruleId: 'SECRET-URL-01',
      relPath: cfgRel,
      fileSha256: validHash,
      matchedExpression: 'postgresql://${encodedUser}:${encodedPassword}@',
    },
  ];
  try {
    makeSyntheticArtifact(tmp);

    // SS-01: Exact reviewed variable-only URL template is classified as false positive
    fs.writeFileSync(cfgPath, validTpl, 'utf8');
    const r01 = scanArtifactForSecrets(tmp, { exceptions: customEx });
    assert.equal(r01.classifiedFalsePositives.length, 1);
    assert.equal(r01.actualSecretFindings, 0);

    // SS-02: Hardcoded username and password URL rejected
    fs.writeFileSync(cfgPath, 'const u = "postgresql://cloud_app:canary_pw@127.0.0.1:5432/db";', 'utf8');
    assert.throws(() => scanArtifactForSecrets(tmp, { exceptions: customEx }), /SECRET-URL-01/);

    // SS-03: Variable username with literal password rejected
    fs.writeFileSync(cfgPath, 'const u = `postgresql://${user}:canary_literal_pw@127.0.0.1`;', 'utf8');
    assert.throws(() => scanArtifactForSecrets(tmp, { exceptions: customEx }), /SECRET-URL-01/);

    // SS-04: Literal username with variable password not blanket-exempted
    fs.writeFileSync(cfgPath, 'const u = `postgresql://cloud_app:${pw}@127.0.0.1`;', 'utf8');
    assert.throws(() => scanArtifactForSecrets(tmp, { exceptions: customEx }), /SECRET-URL-01/);

    // SS-05: Literal secret embedded inside interpolation rejected
    fs.writeFileSync(cfgPath, 'const u = `postgresql://${user}:${"canary_secret"}@127.0.0.1`;', 'utf8');
    assert.throws(() => scanArtifactForSecrets(tmp, { exceptions: customEx }), /SECRET-URL-01/);

    // SS-06: Separate hardcoded URL in same file rejected
    const withExtra = validTpl + '\nconst x = "postgresql://a:b@127.0.0.1";';
    const ex06 = [{ ...customEx[0], fileSha256: sha(withExtra) }];
    fs.writeFileSync(cfgPath, withExtra, 'utf8');
    assert.throws(() => scanArtifactForSecrets(tmp, { exceptions: ex06 }), /SECRET-URL-01/);

    // SS-07: Separate hardcoded URL on same line rejected
    const sameLine = validTpl + ' const y = "postgresql://a:b@127.0.0.1";';
    const ex07 = [{ ...customEx[0], fileSha256: sha(sameLine) }];
    fs.writeFileSync(cfgPath, sameLine, 'utf8');
    assert.throws(() => scanArtifactForSecrets(tmp, { exceptions: ex07 }), /SECRET-URL-01/);

    // SS-08: Matching expression in unapproved file not exempted
    fs.writeFileSync(cfgPath, '// clean\n', 'utf8');
    fs.writeFileSync(path.join(tmp, 'apps/api/dist/other.js'), validTpl, 'utf8');
    assert.throws(() => scanArtifactForSecrets(tmp, { exceptions: customEx }), /SECRET-URL-01/);
    fs.rmSync(path.join(tmp, 'apps/api/dist/other.js'));

    // SS-09: Changed file fingerprint invalidates reviewed exception
    fs.writeFileSync(cfgPath, validTpl + '\n// extra comment', 'utf8');
    assert.throws(() => scanArtifactForSecrets(tmp, { exceptions: customEx }), /SECRET-URL-01/);

    // SS-10: Modified template expression does not inherit exception
    const modTpl = 'return `postgresql://${otherUser}:${otherPass}@${host}`;';
    fs.writeFileSync(cfgPath, modTpl, 'utf8');
    assert.throws(
      () => scanArtifactForSecrets(tmp, { exceptions: [{ ...customEx[0], fileSha256: sha(modTpl) }] }),
      /SECRET-URL-01/
    );

    // SS-11: Raw synthetic secret detection (PGPASSWORD)
    fs.writeFileSync(cfgPath, 'const s = "PGPASSWORD=canary_raw_secret";', 'utf8');
    assert.throws(() => scanArtifactForSecrets(tmp, { exceptions: customEx }), /SECRET-ENV-01/);

    // SS-12: Private key header detection
    fs.writeFileSync(cfgPath, '-----BEGIN RSA PRIVATE KEY-----\n', 'utf8');
    assert.throws(() => scanArtifactForSecrets(tmp, { exceptions: customEx }), /SECRET-KEY-01/);

    // SS-13: Environment-file rejection
    fs.writeFileSync(cfgPath, '// clean\n', 'utf8');
    fs.writeFileSync(path.join(tmp, '.env.local'), 'KEY=val\n', 'utf8');
    assert.throws(() => scanArtifactForSecrets(tmp, { exceptions: customEx }), /Forbidden environment file/);
    fs.rmSync(path.join(tmp, '.env.local'));

    // SS-14: Nonexistent root / fs error fails closed
    assert.throws(() => scanArtifactForSecrets(path.join(tmp, 'missing-dir')));

    // SS-15: Internal dependency-link targets included in scanner coverage
    const linkedPkg = path.join(tmp, 'node_modules/.pnpm/dep/node_modules/dep');
    fs.mkdirSync(linkedPkg, { recursive: true });
    fs.writeFileSync(path.join(linkedPkg, 'index.js'), 'const p = "PGPASSWORD=linked_canary";', 'utf8');
    const depLink = path.join(tmp, 'packages/database/node_modules/dep');
    fs.symlinkSync(linkedPkg, depLink, 'junction');
    assert.throws(() => scanArtifactForSecrets(tmp, { exceptions: customEx }), /SECRET-ENV-01/);
    fs.rmSync(depLink, { recursive: true, force: true });
    fs.rmSync(linkedPkg, { recursive: true, force: true });

    // SS-16: Separate scanner rule still rejects content in reviewed file
    const withKey = validTpl + '\n// BEGIN OPENSSH PRIVATE KEY';
    const ex16 = [{ ...customEx[0], fileSha256: sha(withKey) }];
    fs.writeFileSync(cfgPath, withKey, 'utf8');
    assert.throws(() => scanArtifactForSecrets(tmp, { exceptions: ex16 }), /SECRET-KEY-01/);

    // Verify canonical REVIEWED_FALSE_POSITIVE_EXCEPTIONS export exists
    assert.equal(REVIEWED_FALSE_POSITIVE_EXCEPTIONS.length, 1);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('R5-A-R5-R3 graph traversal regression suite (GT-01 through GT-12)', () => {
  const base = fs.mkdtempSync(path.join(ROOT, 'infrastructure/security/reports/rt-test-gt-'));
  const extDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-gt-ext-'));
  try {
    // ── Helpers ───────────────────────────────────────────────────────────────
    const sha = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex').toUpperCase();

    function makeArt(name) {
      const dir = path.join(base, name);
      makeSyntheticArtifact(dir);
      return dir;
    }

    // GT-01: Plain directory tree with no links — scan succeeds, no links counted
    {
      const art = makeArt('gt01');
      const r = scanArtifactForSecrets(art);
      assert.equal(r.externalLinks, 0, 'GT-01: externalLinks must be 0');
      assert.equal(r.ancestorCyclesDetected, 0, 'GT-01: no cycles');
      assert.equal(r.actualSecretFindings, 0, 'GT-01: no secrets');
      assert.ok(r.filesInspected > 0, 'GT-01: files must be inspected');
    }

    // GT-02: Two junctions to the same canonical dir (DAG diamond, like reflect-metadata)
    //         Both must be accepted; repeatedCompletedDirRefs must be >= 1
    {
      const art = makeArt('gt02');
      const storePkg = path.join(art, 'node_modules/.pnpm/shared@1.0.0/node_modules/shared');
      fs.mkdirSync(storePkg, { recursive: true });
      fs.writeFileSync(path.join(storePkg, 'index.js'), '// shared clean\n', 'utf8');
      // First junction — different logical path, same canonical target
      const junc1 = path.join(art, 'apps/api/node_modules/shared');
      fs.mkdirSync(path.dirname(junc1), { recursive: true });
      fs.symlinkSync(storePkg, junc1, 'junction');
      // Second junction — different logical path, same canonical target
      const junc2 = path.join(art, 'node_modules/.pnpm/node_modules/shared');
      fs.mkdirSync(path.dirname(junc2), { recursive: true });
      fs.symlinkSync(storePkg, junc2, 'junction');
      const r = scanArtifactForSecrets(art);
      assert.ok(r.internalLinks >= 2, 'GT-02: at least 2 internal links');
      assert.ok(r.repeatedCompletedDirRefs >= 1, 'GT-02: shared canonical dir must be a repeated ref');
      assert.equal(r.ancestorCyclesDetected, 0, 'GT-02: no cycles');
      assert.equal(r.externalLinks, 0, 'GT-02: no external links');
    }

    // GT-03: Shared canonical dir contains a synthetic secret — secret detected despite deduplication
    {
      const art = makeArt('gt03');
      const storePkg = path.join(art, 'node_modules/.pnpm/leaky@1.0.0/node_modules/leaky');
      fs.mkdirSync(storePkg, { recursive: true });
      // The store dir is visited via junc1, so junc2 would be a repeated ref — but
      // the SECRET must be detected during the FIRST visit regardless.
      fs.writeFileSync(path.join(storePkg, 'index.js'), 'const u = "postgresql://a:canary_gt03@127.0.0.1";', 'utf8');
      const junc1 = path.join(art, 'apps/api/node_modules/leaky');
      fs.mkdirSync(path.dirname(junc1), { recursive: true });
      fs.symlinkSync(storePkg, junc1, 'junction');
      assert.throws(() => scanArtifactForSecrets(art), /SECRET-URL-01/, 'GT-03: secret in shared dir detected');
    }

    // GT-04: uniqueCanonicalDirs does not inflate with repeated logical visits
    {
      const art = makeArt('gt04');
      const storePkg = path.join(art, 'node_modules/.pnpm/counter@1.0.0/node_modules/counter');
      fs.mkdirSync(storePkg, { recursive: true });
      fs.writeFileSync(path.join(storePkg, 'index.js'), '// clean\n', 'utf8');
      const junc1 = path.join(art, 'apps/api/node_modules/counter');
      const junc2 = path.join(art, 'node_modules/.pnpm/node_modules/counter');
      fs.mkdirSync(path.dirname(junc1), { recursive: true });
      fs.mkdirSync(path.dirname(junc2), { recursive: true });
      fs.symlinkSync(storePkg, junc1, 'junction');
      fs.symlinkSync(storePkg, junc2, 'junction');
      // A third junction for good measure
      const junc3 = path.join(art, 'packages/database/node_modules/counter');
      fs.symlinkSync(storePkg, junc3, 'junction');
      const rBefore = scanArtifactForSecrets(art);
      // All 3 junctions point to the same canonical dir; it was already traversed once,
      // so all 3 remaining visits are repeated refs.
      assert.equal(rBefore.repeatedCompletedDirRefs, 3, 'GT-04: 3 repeated refs — dir was visited once then skipped 3 times');
      assert.equal(rBefore.uniqueCanonicalDirs, 23, 'GT-04: exact uniqueCanonicalDirs count (23) without inflation');
      assert.equal(rBefore.ancestorCyclesDetected, 0, 'GT-04: no cycles');
    }

    // GT-05: True ancestor cycle (a junction back to its own ancestor) must be detected and rejected
    {
      const art = makeArt('gt05');
      const cycDir = path.join(art, 'node_modules/cyc-gt05');
      fs.mkdirSync(cycDir, { recursive: true });
      // Junction from cyc-gt05/loop -> node_modules (ancestor of cyc-gt05)
      const loopLink = path.join(cycDir, 'loop');
      fs.symlinkSync(path.join(art, 'node_modules'), loopLink, 'junction');
      assert.throws(() => scanArtifactForSecrets(art), /Circular link detected/, 'GT-05: ancestor cycle rejected');
    }

    // GT-06: External junction still rejected even after internal junctions have been visited
    {
      const art = makeArt('gt06');
      // First, create a valid internal junction that gets visited
      const storePkg = path.join(art, 'node_modules/.pnpm/ok@1.0.0/node_modules/ok');
      fs.mkdirSync(storePkg, { recursive: true });
      fs.writeFileSync(path.join(storePkg, 'index.js'), '// ok\n', 'utf8');
      const intJunc = path.join(art, 'apps/api/node_modules/ok');
      fs.mkdirSync(path.dirname(intJunc), { recursive: true });
      fs.symlinkSync(storePkg, intJunc, 'junction');
      // Then create an external junction
      const extJunc = path.join(art, 'apps/api/node_modules/evil');
      fs.writeFileSync(path.join(extDir, 'ext.js'), '// ext\n', 'utf8');
      fs.symlinkSync(extDir, extJunc, 'junction');
      assert.throws(() => scanArtifactForSecrets(art), /escapes runtime boundary/, 'GT-06: external junction rejected after internal visit');
    }

    // GT-07: Broken junction (target does not exist) causes a thrown error (fail-closed)
    {
      const art = makeArt('gt07');
      const brokenTarget = path.join(art, 'node_modules/does-not-exist-canonical');
      const brokenJunc = path.join(art, 'apps/api/node_modules/broken');
      fs.mkdirSync(path.dirname(brokenJunc), { recursive: true });
      fs.symlinkSync(brokenTarget, brokenJunc, 'junction');
      assert.throws(() => scanArtifactForSecrets(art), undefined, 'GT-07: broken junction fails closed');
    }

    // GT-08: Scanner errors (unreadable files are not constructable on Windows without admin;
    //         instead verify that lstatSync on a missing path throws — fail-closed on fs errors)
    {
      const art = makeArt('gt08');
      // assertPathContainment calls lstatSync on the target path; a missing intermediate throws.
      // Verify by creating a junction to a path that doesn't yet exist and confirm error propagates.
      const ghostJunc = path.join(art, 'apps/api/node_modules/ghost');
      fs.mkdirSync(path.dirname(ghostJunc), { recursive: true });
      fs.symlinkSync(path.join(art, 'node_modules/nonexistent'), ghostJunc, 'junction');
      assert.throws(() => scanArtifactForSecrets(art), undefined, 'GT-08: fs resolution error fails closed');
    }

    // GT-09: Failed mid-scan must NOT mark the canonical dir as fully visited
    {
      const art = makeArt('gt09');
      // Create a store dir that will cause a scan failure (contains an external link)
      const storePkg = path.join(art, 'node_modules/.pnpm/partial@1.0.0/node_modules/partial');
      fs.mkdirSync(storePkg, { recursive: true });
      fs.writeFileSync(path.join(storePkg, 'clean.js'), '// clean\n', 'utf8');
      // This embedded external junction inside the store dir will fail assertPathContainment
      const embeddedExt = path.join(storePkg, 'ext-link');
      fs.symlinkSync(extDir, embeddedExt, 'junction');
      const junc = path.join(art, 'apps/api/node_modules/partial');
      fs.mkdirSync(path.dirname(junc), { recursive: true });
      fs.symlinkSync(storePkg, junc, 'junction');
      // Scan must throw (fail-closed)
      assert.throws(() => scanArtifactForSecrets(art), /escapes runtime boundary/, 'GT-09: mid-scan failure propagates');
    }

    // GT-10: Independent scanArtifactForSecrets calls start with fresh state (no cross-call contamination)
    {
      const artA = makeArt('gt10a');
      const artB = makeArt('gt10b');
      // Scan artA first
      const rA = scanArtifactForSecrets(artA);
      assert.equal(rA.ancestorCyclesDetected, 0, 'GT-10: artA no cycles');
      // Scan artB — must succeed independently
      const rB = scanArtifactForSecrets(artB);
      assert.equal(rB.ancestorCyclesDetected, 0, 'GT-10: artB no cycles');
      // Counts must reflect artB alone (no state leakage from artA)
      assert.ok(rB.filesInspected > 0, 'GT-10: artB fresh state');
    }

    // GT-11: Alternate logical path to the same canonical file cannot inherit an exception registered
    //         for a different relPath
    {
      const art = makeArt('gt11');
      const cfgRel = 'packages/database/dist/config.js';
      const cfgContent = 'return `postgresql://${encodedUser}:${encodedPassword}@${host}`;';
      const cfgHash = sha(cfgContent);
      // Write the reviewed content under its approved path
      fs.writeFileSync(path.join(art, cfgRel), cfgContent, 'utf8');
      const approvedEx = [{
        ruleId: 'SECRET-URL-01',
        relPath: cfgRel,
        fileSha256: cfgHash,
        matchedExpression: 'postgresql://${encodedUser}:${encodedPassword}@',
      }];
      // Scan passes for the approved relPath
      const rOk = scanArtifactForSecrets(art, { exceptions: approvedEx });
      assert.equal(rOk.classifiedFalsePositives.length, 1, 'GT-11: approved relPath classified');

      // Now add the SAME content under an ALTERNATE path — exception must NOT apply
      const altRel = 'apps/api/dist/config-alias.js';
      fs.writeFileSync(path.join(art, altRel), cfgContent, 'utf8');
      assert.throws(
        () => scanArtifactForSecrets(art, { exceptions: approvedEx }),
        /SECRET-URL-01/,
        'GT-11: alternate relPath cannot inherit exception'
      );
      fs.rmSync(path.join(art, altRel));
    }

    // GT-12: .env file inside a repeated-reference directory must still be rejected
    //         (The .env check fires per-entry name before containment or visit checks)
    {
      const art = makeArt('gt12');
      const storePkg = path.join(art, 'node_modules/.pnpm/envtest@1.0.0/node_modules/envtest');
      fs.mkdirSync(storePkg, { recursive: true });
      fs.writeFileSync(path.join(storePkg, 'index.js'), '// clean\n', 'utf8');
      // Junc1 is visited first; junc2 would be a repeated ref but we place .env in storePkg
      // so it is caught during the FIRST visit (via junc1 or direct traversal of storePkg).
      // The .env check fires on entry.name, independent of visitedDirs.
      const junc1 = path.join(art, 'apps/api/node_modules/envtest');
      fs.mkdirSync(path.dirname(junc1), { recursive: true });
      fs.symlinkSync(storePkg, junc1, 'junction');
      // Write .env inside the canonical store dir
      fs.writeFileSync(path.join(storePkg, '.env'), 'SECRET=canary\n', 'utf8');
      assert.throws(() => scanArtifactForSecrets(art), /Forbidden environment file/, 'GT-12: .env in repeated-ref dir rejected');
    }

  } finally {
    fs.rmSync(base, { recursive: true, force: true });
    fs.rmSync(extDir, { recursive: true, force: true });
  }
});

test('R5-A-R5-R4 canonical identity regression suite (CI-01 through CI-10)', () => {
  const base = fs.mkdtempSync(path.join(ROOT, 'infrastructure/security/reports/rt-test-ci-'));
  const extDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rt-ci-ext-'));
  try {
    const sha = (s) => crypto.createHash('sha256').update(s, 'utf8').digest('hex').toUpperCase();

    function makeArt(name) {
      const dir = path.join(base, name);
      makeSyntheticArtifact(dir);
      return dir;
    }

    // CI-01: Windows uppercase and lowercase drive-letter references produce the same canonical identity
    // (unit check + actual Windows filesystem scan with lowercase drive root vs uppercase junction target)
    assert.equal(
      toCanonicalIdentity('d:\\developer-cloud\\Pkg\\File.js', 'win32'),
      toCanonicalIdentity('D:\\developer-cloud\\Pkg\\File.js', 'win32'),
      'CI-01: win32 drive letter case normalized'
    );
    assert.notEqual(
      toCanonicalIdentity('d:\\developer-cloud\\Pkg\\File.js', 'win32'),
      toCanonicalIdentity('d:\\developer-cloud\\pkg\\file.js', 'win32'),
      'CI-01: win32 non-drive path segments are not blindly lowercased'
    );

    // CI-02: Linux differently cased paths remain distinct (parameterized platform-specific test)
    assert.notEqual(
      toCanonicalIdentity('/opt/app/Config.js', 'linux'),
      toCanonicalIdentity('/opt/app/config.js', 'linux'),
      'CI-02: linux differently cased paths remain distinct'
    );

    // CI-03, CI-04, CI-05: Actual Windows filesystem scan with lowercase drive root ('d:\\...')
    // and NTFS junction resolving to uppercase drive ('D:\\...'):
    // shared canonical dir is deduplicated, exact uniqueCanonicalDirs and uniqueCanonicalFiles asserted.
    {
      const artUpper = makeArt('ci03');
      const storePkg = path.join(artUpper, 'node_modules/.pnpm/shared-ci@1.0.0/node_modules/shared-ci');
      fs.mkdirSync(storePkg, { recursive: true });
      fs.writeFileSync(path.join(storePkg, 'a.js'), '// a\n', 'utf8');
      fs.writeFileSync(path.join(storePkg, 'b.js'), '// b\n', 'utf8');
      const junc1 = path.join(artUpper, 'apps/api/node_modules/shared-ci');
      fs.mkdirSync(path.dirname(junc1), { recursive: true });
      fs.symlinkSync(storePkg, junc1, 'junction');
      // Pass lowercase drive letter root explicitly to reproduce real-world d:\ vs D:\ junction mismatch
      const artLower = artUpper.replace(/^[A-Z]:/, (d) => d.toLowerCase());
      const res = scanArtifactForSecrets(artLower);
      // makeSyntheticArtifact has 17 files; storePkg adds 2 files = 19 physical files
      assert.equal(res.repeatedCompletedDirRefs, 1, 'CI-03: shared canonical dir deduplicated across d:\\ and D:\\');
      assert.equal(res.uniqueCanonicalDirs, 22, 'CI-04: exact uniqueCanonicalDirs count (22) without d:\\ vs D:\\ inflation');
      assert.equal(res.uniqueCanonicalFiles, 19, 'CI-05: exact uniqueCanonicalFiles count (19) matching physical files');
      assert.equal(res.filesInspected, 19, 'CI-05: filesInspected matches physical files (19)');
    }

    // CI-06: Canonical identity normalization cannot bypass containment
    {
      const art = makeArt('ci06');
      const extJunc = path.join(art, 'apps/api/node_modules/evil-ci');
      fs.mkdirSync(path.dirname(extJunc), { recursive: true });
      fs.writeFileSync(path.join(extDir, 'ext.js'), '// ext\n', 'utf8');
      fs.symlinkSync(extDir, extJunc, 'junction');
      const artLower = art.replace(/^[A-Z]:/, (d) => d.toLowerCase());
      assert.throws(() => scanArtifactForSecrets(artLower), /escapes runtime boundary/, 'CI-06: external junction rejected');
    }

    // CI-07: Active ancestor cycle detection remains effective under lowercase drive root
    {
      const art = makeArt('ci07');
      const cycDir = path.join(art, 'node_modules/cyc-ci07');
      fs.mkdirSync(cycDir, { recursive: true });
      fs.symlinkSync(path.join(art, 'node_modules'), path.join(cycDir, 'loop'), 'junction');
      const artLower = art.replace(/^[A-Z]:/, (d) => d.toLowerCase());
      assert.throws(() => scanArtifactForSecrets(artLower), /Circular link detected/, 'CI-07: ancestor cycle rejected');
    }

    // CI-08: Path-specific scanner exceptions remain restricted to approved logical paths
    {
      const art = makeArt('ci08');
      const cfgRel = 'packages/database/dist/config.js';
      const cfgContent = 'return `postgresql://${encodedUser}:${encodedPassword}@${host}`;';
      const approvedEx = [{
        ruleId: 'SECRET-URL-01',
        relPath: cfgRel,
        fileSha256: sha(cfgContent),
        matchedExpression: 'postgresql://${encodedUser}:${encodedPassword}@',
      }];
      fs.writeFileSync(path.join(art, cfgRel), cfgContent, 'utf8');
      const altPath = path.join(art, 'apps/api/dist/config-alias.js');
      fs.writeFileSync(altPath, cfgContent, 'utf8');
      const artLower = art.replace(/^[A-Z]:/, (d) => d.toLowerCase());
      assert.throws(() => scanArtifactForSecrets(artLower, { exceptions: approvedEx }), /SECRET-URL-01/, 'CI-08: alias relPath rejected');
    }

    // CI-09: Shared target containing a synthetic secret is still rejected
    {
      const art = makeArt('ci09');
      const storePkg = path.join(art, 'node_modules/.pnpm/leaky-ci@1.0.0/node_modules/leaky-ci');
      fs.mkdirSync(storePkg, { recursive: true });
      fs.writeFileSync(path.join(storePkg, 'leak.js'), 'const u = "postgresql://a:canary_ci09@127.0.0.1";', 'utf8');
      const junc1 = path.join(art, 'apps/api/node_modules/leaky-ci');
      fs.mkdirSync(path.dirname(junc1), { recursive: true });
      fs.symlinkSync(storePkg, junc1, 'junction');
      const artLower = art.replace(/^[A-Z]:/, (d) => d.toLowerCase());
      assert.throws(() => scanArtifactForSecrets(artLower), /SECRET-URL-01/, 'CI-09: secret in shared target rejected');
    }

    // CI-10: Separate independent scans use fresh traversal state
    {
      const artA = makeArt('ci10a');
      const artB = makeArt('ci10b');
      const rA = scanArtifactForSecrets(artA.replace(/^[A-Z]:/, (d) => d.toLowerCase()));
      const rB = scanArtifactForSecrets(artB.replace(/^[A-Z]:/, (d) => d.toLowerCase()));
      assert.equal(rA.uniqueCanonicalFiles, 17, 'CI-10: artA fresh count');
      assert.equal(rB.uniqueCanonicalFiles, 17, 'CI-10: artB fresh count');
    }
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
    fs.rmSync(extDir, { recursive: true, force: true });
  }
});
