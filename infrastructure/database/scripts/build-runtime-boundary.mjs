import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex').toUpperCase();
}

function assertNoSymlink(targetPath) {
  if (fs.existsSync(targetPath)) {
    const st = fs.lstatSync(targetPath);
    if (st.isSymbolicLink()) {
      throw new Error(`Symlink/reparse point forbidden: ${targetPath}`);
    }
  }
}

export const ALLOWED_API_DIST_FILES = new Set([
  'app.module.js',
  'health.controller.js',
  'main.js',
  'database/database.module.js',
  'database/database.service.js',
]);

export const ALLOWED_DB_DIST_FILES = new Set([
  'client.d.ts',
  'client.js',
  'config.d.ts',
  'config.js',
  'index.d.ts',
  'index.js',
]);

function walkFiles(dir, baseDir = dir) {
  const results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) {
      throw new Error(`Symlink forbidden in walk: ${full}`);
    }
    if (entry.isDirectory()) {
      results.push(...walkFiles(full, baseDir));
    } else if (entry.isFile()) {
      results.push(path.relative(baseDir, full).replace(/\\/g, '/'));
    }
  }
  return results.sort();
}

function isExcludedAppDistFile(rel) {
  return rel.startsWith('tests/') || /\.test\.(?:[cm]?js|d\.ts|ts)$/i.test(rel) || rel.endsWith('.map');
}

function isAllowedDbDistFile(rel) {
  if (ALLOWED_DB_DIST_FILES.has(rel)) return true;
  if (rel.startsWith('generated/prisma/') && /\.(?:js|d\.ts)$/i.test(rel)) return true;
  return false;
}

export function stageAllowedDistFiles(rootDir, outDir) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedOut = path.resolve(outDir);
  if (!isPathInside(resolvedRoot, resolvedOut)) {
    throw new Error(`Output directory escapes root: ${resolvedOut}`);
  }

  const copied = [];
  const excluded = [];

  const apiDistSrc = path.join(resolvedRoot, 'apps/api/dist');
  for (const rel of walkFiles(apiDistSrc)) {
    if (isExcludedAppDistFile(rel)) {
      excluded.push(`apps/api/dist/${rel}`);
      continue;
    }
    if (!ALLOWED_API_DIST_FILES.has(rel)) {
      throw new Error(`Unexpected application file in apps/api/dist: ${rel}`);
    }
    const dest = path.join(resolvedOut, 'apps/api/dist', rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(apiDistSrc, rel), dest);
    copied.push(`apps/api/dist/${rel}`);
  }

  const dbDistSrc = path.join(resolvedRoot, 'packages/database/dist');
  for (const rel of walkFiles(dbDistSrc)) {
    if (isExcludedAppDistFile(rel)) {
      excluded.push(`packages/database/dist/${rel}`);
      continue;
    }
    if (!isAllowedDbDistFile(rel)) {
      throw new Error(`Unexpected application file in packages/database/dist: ${rel}`);
    }
    const dest = path.join(resolvedOut, 'packages/database/dist', rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.copyFileSync(path.join(dbDistSrc, rel), dest);
    copied.push(`packages/database/dist/${rel}`);
  }

  return { copied, excluded };
}

export function toCanonicalIdentity(canonicalPath, platform = process.platform) {
  if (platform === 'win32') {
    return canonicalPath.replace(/^[a-z]:/, (drive) => drive.toUpperCase());
  }
  return canonicalPath;
}

export function isPathInside(canonicalRoot, canonicalTarget) {
  const rel = path.relative(canonicalRoot, canonicalTarget);
  if (rel === '') return true;
  if (path.isAbsolute(rel)) return false;
  if (rel === '..' || rel.startsWith('..' + path.sep) || rel.startsWith('../')) return false;
  return true;
}

export function resolveTrustedRoot(rootBoundary, expectedRoot = null) {
  const resolved = path.resolve(rootBoundary);
  const rootStat = fs.lstatSync(resolved);
  if (rootStat.isSymbolicLink()) {
    throw new Error(`Unexpected root redirection (symlink): ${resolved}`);
  }
  const realRoot = fs.realpathSync(resolved);
  if (expectedRoot !== null) {
    const realExpected = fs.realpathSync(path.resolve(expectedRoot));
    if (toCanonicalIdentity(realRoot) !== toCanonicalIdentity(realExpected)) {
      throw new Error(`Unexpected root redirection: ${realRoot} !== ${realExpected}`);
    }
  }
  return realRoot;
}

export function assertPathContainment(rootBoundary, targetPath, options = {}) {
  const { allowInternalLinks = false, expectedRoot = null } = options;
  const realRoot = resolveTrustedRoot(rootBoundary, expectedRoot);
  const resolvedTarget = path.resolve(path.resolve(rootBoundary), targetPath);

  if (!isPathInside(path.resolve(rootBoundary), resolvedTarget)) {
    throw new Error(`Path escapes runtime boundary: ${resolvedTarget}`);
  }

  // Check intermediate directory components up to rootBoundary
  let cur = path.dirname(resolvedTarget);
  const rootResolved = path.resolve(rootBoundary);
  while (cur.length > rootResolved.length && isPathInside(rootResolved, cur)) {
    const st = fs.lstatSync(cur);
    if (st.isSymbolicLink()) {
      if (!allowInternalLinks) {
        throw new Error(`Intermediate directory link forbidden: ${cur}`);
      }
      const realIntermediate = fs.realpathSync(cur);
      if (!isPathInside(realRoot, realIntermediate)) {
        throw new Error(`Intermediate directory link escapes runtime boundary: ${cur} -> ${realIntermediate}`);
      }
    }
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }

  const targetStat = fs.lstatSync(resolvedTarget);
  const isLink = targetStat.isSymbolicLink();
  if (isLink && !allowInternalLinks) {
    throw new Error(`External or symbolic link forbidden: ${resolvedTarget}`);
  }

  const realTarget = fs.realpathSync(resolvedTarget);
  if (!isPathInside(realRoot, realTarget)) {
    throw new Error(`Path escapes runtime boundary: ${resolvedTarget} -> ${realTarget}`);
  }

  return { realRoot, realTarget, isLink };
}

export const SECRET_SCAN_RULES = [
  {
    id: 'SECRET-KEY-01',
    regex: /BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY/g,
  },
  {
    id: 'SECRET-URL-01',
    regex: /postgres(?:ql)?:\/\/[^:\s]+:(?!\[REDACTED\]|<|offline_placeholder)[^@\s]+@/g,
  },
  {
    id: 'SECRET-ENV-01',
    regex: /PGPASSWORD=(?!\[REDACTED\]|<)[^\s'";]+/g,
  },
];

export const REVIEWED_FALSE_POSITIVE_EXCEPTIONS = [
  {
    ruleId: 'SECRET-URL-01',
    relPath: 'packages/database/dist/config.js',
    fileSha256: '9F37EF993A9B96AAE08F262FF843154718146C7E8CE2C92507B65E1A10E9F004',
    matchedExpression: 'postgresql://${encodedUser}:${encodedPassword}@',
  },
];

export function scanArtifactForSecrets(artifactDir, options = {}) {
  const realRoot = resolveTrustedRoot(artifactDir, options.expectedRoot ?? null);
  const exceptions = options.exceptions ?? REVIEWED_FALSE_POSITIVE_EXCEPTIONS;
  // activeDirs: canonical dir identities currently on the recursion call stack — detects true ancestor cycles.
  // visitedDirs: canonical dir identities whose contents have been fully scanned — prevents redundant re-scans
  //              of shared pnpm store references (DAG diamond pattern). Shared references are silently
  //              skipped (not an error); only entries in activeDirs indicate a true cycle.
  const rootId = toCanonicalIdentity(realRoot);
  const visitedDirs = new Set([rootId]);
  const activeDirs = new Set([rootId]);
  const uniqueCanonicalFiles = new Set();
  const classifiedFalsePositives = [];
  let filesInspected = 0;
  let internalLinks = 0;
  let externalLinks = 0;
  let logicalDirRefs = 0;
  let logicalFileRefs = 0;
  let repeatedCompletedDirRefs = 0;
  let ancestorCyclesDetected = 0;

  function walk(dir, inNodeModules) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      const isNm = inNodeModules || entry.name === 'node_modules';
      if (/^\.env/i.test(entry.name)) {
        throw new Error(`Forbidden environment file in artifact: ${full}`);
      }
      let check;
      try {
        // assertPathContainment is called for EVERY entry — containment is validated regardless of
        // whether the canonical target directory has already been visited.
        check = assertPathContainment(realRoot, full, { allowInternalLinks: isNm });
      } catch (err) {
        if (entry.isSymbolicLink()) externalLinks += 1;
        throw err;
      }
      if (check.isLink) {
        internalLinks += 1;
      }

      const targetStat = fs.statSync(check.realTarget);
      const targetId = toCanonicalIdentity(check.realTarget);
      if (targetStat.isDirectory()) {
        logicalDirRefs += 1;
        if (activeDirs.has(targetId)) {
          // The canonical target is an ancestor of the current recursion frame — this is a true cycle.
          ancestorCyclesDetected += 1;
          throw new Error(`Circular link detected: ${full} -> ${check.realTarget}`);
        }
        if (visitedDirs.has(targetId)) {
          // Canonical target was already fully scanned in a prior branch of the DAG (shared reference).
          // This is legitimate pnpm store deduplication — skip re-scan, do NOT throw.
          repeatedCompletedDirRefs += 1;
          continue;
        }
        // Enter new canonical directory: add to active stack, scan, then mark visited on success.
        activeDirs.add(targetId);
        try {
          walk(check.realTarget, isNm);
        } finally {
          // Always remove from active stack on exit (whether success or error).
          activeDirs.delete(targetId);
        }
        // Mark as fully scanned only after successful completion.
        visitedDirs.add(targetId);
      } else if (targetStat.isFile()) {
        logicalFileRefs += 1;
        filesInspected += 1;
        uniqueCanonicalFiles.add(targetId);
        const ext = path.extname(entry.name).toLowerCase();
        if (['.js', '.mjs', '.cjs', '.json', '.yaml', '.yml', '.txt', '.npmrc'].includes(ext)) {
          const buf = fs.readFileSync(check.realTarget);
          const content = buf.toString('utf8');
          const relPath = path.relative(realRoot, full).replace(/\\/g, '/');
          let fileHash = null;
          for (const rule of SECRET_SCAN_RULES) {
            for (const m of content.matchAll(rule.regex)) {
              if (fileHash === null) fileHash = sha256(buf);
              const matchedException = exceptions.find(
                (ex) =>
                  ex.ruleId === rule.id &&
                  ex.relPath === relPath &&
                  ex.fileSha256 === fileHash &&
                  ex.matchedExpression === m[0]
              );
              if (matchedException) {
                classifiedFalsePositives.push({
                  ruleId: rule.id,
                  relPath,
                  fileSha256: fileHash,
                  matchedExpression: m[0],
                });
              } else {
                throw new Error(`Secret pattern matched (${rule.id}) in ${full}`);
              }
            }
          }
        }
      }
    }
  }

  walk(realRoot, false);
  return {
    filesInspected,
    internalLinks,
    externalLinks,
    logicalDirRefs,
    uniqueCanonicalDirs: visitedDirs.size,
    repeatedCompletedDirRefs,
    ancestorCyclesDetected,
    logicalFileRefs,
    uniqueCanonicalFiles: uniqueCanonicalFiles.size,
    rulesApplied: SECRET_SCAN_RULES.map((r) => r.id),
    classifiedFalsePositives,
    actualSecretFindings: 0,
    scannerErrors: 0,
  };
}

export function validateRuntimeArtifact(artifactDir, options = {}) {
  const realRoot = resolveTrustedRoot(artifactDir, options.expectedRoot ?? null);
  const requiredStrict = [
    'apps/api/dist/main.js',
    'packages/database/dist/index.js',
    'packages/database/dist/generated/prisma/client.js',
  ];
  const requiredDeps = [
    'packages/database/node_modules/@prisma/client/runtime/client.js',
    'packages/database/node_modules/@prisma/client/runtime/query_compiler_fast_bg.postgresql.js',
    'packages/database/node_modules/@prisma/client/runtime/query_compiler_fast_bg.postgresql.wasm-base64.js',
    'packages/database/node_modules/@prisma/adapter-pg/package.json',
    'packages/database/node_modules/pg/package.json',
  ];

  for (const rel of requiredStrict) {
    const full = path.join(realRoot, rel);
    if (!fs.existsSync(full)) {
      throw new Error(`Missing required runtime asset: ${rel}`);
    }
    assertPathContainment(realRoot, full, { allowInternalLinks: false });
  }
  for (const rel of requiredDeps) {
    const full = path.join(realRoot, rel);
    if (!fs.existsSync(full)) {
      throw new Error(`Missing required runtime asset: ${rel}`);
    }
    assertPathContainment(realRoot, full, { allowInternalLinks: true });
  }

  const scanStats = scanArtifactForSecrets(realRoot);
  return {
    ok: true,
    checkedAssets: requiredStrict.length + requiredDeps.length,
    ...scanStats,
  };
}

export function buildRuntimeManifests(rootDir, outDir) {
  const resolvedRoot = path.resolve(rootDir);
  const resolvedOut = path.resolve(outDir);
  if (!isPathInside(resolvedRoot, resolvedOut)) {
    throw new Error(`Output directory escapes root: ${resolvedOut}`);
  }

  const rootPkg = JSON.parse(fs.readFileSync(path.join(resolvedRoot, 'package.json'), 'utf8'));
  const apiPkg = JSON.parse(fs.readFileSync(path.join(resolvedRoot, 'apps/api/package.json'), 'utf8'));
  const dbPkg = JSON.parse(fs.readFileSync(path.join(resolvedRoot, 'packages/database/package.json'), 'utf8'));

  const srcOverrides = rootPkg.pnpm?.overrides ?? {};
  const runtimeOverrides = {};
  for (const [k, v] of Object.entries(srcOverrides)) {
    if (k.startsWith('@nestjs/')) {
      runtimeOverrides[k] = v;
    }
  }

  const runtimeRootPkg = {
    name: `${rootPkg.name}-runtime`,
    version: rootPkg.version,
    private: true,
    packageManager: rootPkg.packageManager,
    engines: rootPkg.engines,
    scripts: {
      start: 'node apps/api/dist/main.js',
    },
    pnpm: {
      overrides: runtimeOverrides,
    },
  };

  const runtimeApiPkg = {
    name: apiPkg.name,
    private: apiPkg.private,
    scripts: {
      start: 'node dist/main.js',
    },
    dependencies: apiPkg.dependencies,
  };

  const runtimeDbPkg = {
    name: dbPkg.name,
    version: dbPkg.version,
    private: dbPkg.private,
    main: dbPkg.main,
    types: dbPkg.types,
    exports: dbPkg.exports,
    dependencies: dbPkg.dependencies,
  };

  const filesToWrite = [
    ['package.json', JSON.stringify(runtimeRootPkg, null, 2) + '\n'],
    ['pnpm-workspace.yaml', 'packages:\n  - apps/*\n  - packages/*\n'],
    ['.npmrc', 'engine-strict=true\nsave-exact=true\n'],
    ['apps/api/package.json', JSON.stringify(runtimeApiPkg, null, 2) + '\n'],
    ['packages/database/package.json', JSON.stringify(runtimeDbPkg, null, 2) + '\n'],
  ];

  fs.mkdirSync(resolvedOut, { recursive: true });
  assertNoSymlink(resolvedOut);

  const manifestEntries = [];
  for (const [rel, content] of filesToWrite) {
    const dest = path.join(resolvedOut, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    assertNoSymlink(path.dirname(dest));
    fs.writeFileSync(dest, content, 'utf8');
    manifestEntries.push({
      path: rel,
      size: Buffer.byteLength(content, 'utf8'),
      sha256: sha256(Buffer.from(content, 'utf8')),
    });
  }

  const ownText =
    `RuntimeBoundaryRoot=${resolvedOut}\n` +
    manifestEntries.map((e) => `${e.path} | Size=${e.size} | SHA256=${e.sha256}`).join('\n') +
    '\n';
  fs.writeFileSync(path.join(resolvedOut, 'OWNERSHIP_MANIFEST.txt'), ownText, 'utf8');
  return manifestEntries;
}

if (import.meta.url === `file:///${process.argv[1].replace(/\\/g, '/')}`) {
  const rootArg = process.argv[2] ?? 'd:\\developer-cloud';
  const outArg =
    process.argv[3] ??
    'd:\\developer-cloud\\infrastructure\\security\\reports\\r5-a-r3-runtime-boundary';
  const stageDist = process.argv.includes('--stage-dist');
  const entries = buildRuntimeManifests(rootArg, outArg);
  for (const e of entries) {
    console.log(`${e.path} | Size=${e.size} | SHA256=${e.sha256}`);
  }
  if (stageDist) {
    const res = stageAllowedDistFiles(rootArg, outArg);
    console.log(`DIST_COPIED=${res.copied.length} | DIST_EXCLUDED=${res.excluded.length}`);
  }
}
