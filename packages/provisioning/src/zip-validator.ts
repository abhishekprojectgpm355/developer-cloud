import { createHash } from 'crypto';
import { createWriteStream } from 'fs';
import { mkdir, readdir, readFile, rm, stat } from 'fs/promises';
import { dirname, join, resolve, sep } from 'path';
import { Transform } from 'stream';
import yauzl from 'yauzl';
import { ProvisioningError } from './types';

export const MAX_COMPRESSED_ARCHIVE_BYTES = 25 * 1024 * 1024; // 25 MiB
export const MAX_EXTRACTED_DEPLOYMENT_BYTES = 50 * 1024 * 1024; // 50 MiB
export const MAX_DEPLOYMENT_FILE_COUNT = 5000;

const WINDOWS_RESERVED_NAMES = new Set([
  'con', 'prn', 'aux', 'nul',
  'com1', 'com2', 'com3', 'com4', 'com5', 'com6', 'com7', 'com8', 'com9',
  'lpt1', 'lpt2', 'lpt3', 'lpt4', 'lpt5', 'lpt6', 'lpt7', 'lpt8', 'lpt9',
]);

export function normalizeAndValidateZipEntryPath(rawFileName: string): {
  normalized: string;
  isDirectory: boolean;
} {
  if (!rawFileName || rawFileName.includes('\0') || rawFileName.includes(':')) {
    throw new ProvisioningError('UNSAFE_ZIP_PATH', `Unsafe ZIP entry path: ${rawFileName}`, false);
  }
  if (rawFileName.startsWith('/') || rawFileName.startsWith('\\') || /^[a-zA-Z]:/.test(rawFileName)) {
    throw new ProvisioningError('UNSAFE_ZIP_PATH', `Absolute path not allowed in ZIP: ${rawFileName}`, false);
  }
  if (rawFileName.includes('\\')) {
    throw new ProvisioningError('UNSAFE_ZIP_PATH', `Backslash not allowed in ZIP path: ${rawFileName}`, false);
  }

  const isDirectory = rawFileName.endsWith('/');
  const trimmed = isDirectory ? rawFileName.slice(0, -1) : rawFileName;
  if (!trimmed) {
    return { normalized: '', isDirectory: true };
  }

  const segments = trimmed.split('/');
  if (Buffer.byteLength(trimmed) > 1024 || segments.length > 32) {
    throw new ProvisioningError('UNSAFE_ZIP_PATH', 'ZIP path exceeds the allowed length or depth.', false);
  }
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw new ProvisioningError('UNSAFE_ZIP_PATH', `Path traversal or empty segment in ZIP: ${rawFileName}`, false);
    }
    if (/[. ]$/.test(seg) || Buffer.byteLength(seg) > 255) {
      throw new ProvisioningError('UNSAFE_ZIP_PATH', 'ZIP path contains an unsupported filename.', false);
    }
    for (let i = 0; i < seg.length; i++) {
      if (seg.charCodeAt(i) < 32) {
        throw new ProvisioningError('UNSAFE_ZIP_PATH', `Control characters in ZIP path: ${rawFileName}`, false);
      }
    }
    const baseNoExt = seg.split('.')[0].toLowerCase();
    if (WINDOWS_RESERVED_NAMES.has(baseNoExt)) {
      throw new ProvisioningError('UNSAFE_ZIP_PATH', `Reserved Windows filename not allowed: ${seg}`, false);
    }
  }

  const normalized = segments.join('/');
  if (!isDirectory && /\.(zip|tar|gz|tgz|7z|rar)$/i.test(normalized)) {
    throw new ProvisioningError(
      'NESTED_ARCHIVE_REJECTED',
      `Nested archive files are not permitted: ${normalized}`,
      false,
    );
  }

  return { normalized, isDirectory };
}

export async function extractAndValidateStaticZip(
  archivePath: string,
  stagingDir: string,
  options?: { requireIndexHtml?: boolean },
): Promise<{ fileCount: number; extractedBytes: number; hasIndexHtml: boolean }> {
  const archiveStat = await stat(archivePath);
  if (archiveStat.size > MAX_COMPRESSED_ARCHIVE_BYTES) {
    throw new ProvisioningError(
      'ARCHIVE_TOO_LARGE',
      `Compressed archive (${archiveStat.size} bytes) exceeds 25 MiB limit`,
      false,
    );
  }

  await rm(stagingDir, { recursive: true, force: true });
  await mkdir(stagingDir, { recursive: true });
  const resolvedRoot = resolve(stagingDir);

  let fileCount = 0;
  let extractedBytes = 0;
  let hasIndexHtml = false;
  const seenLowerPaths = new Set<string>();

  await new Promise<void>((resolvePromise, rejectPromise) => {
    yauzl.open(archivePath, { lazyEntries: true }, (openErr, zipfile) => {
      if (openErr || !zipfile) {
        rejectPromise(
          new ProvisioningError(
            'INVALID_ZIP_ARCHIVE',
            openErr?.message ?? 'Failed to open ZIP archive',
            false,
          ),
        );
        return;
      }
      if (zipfile.entryCount > MAX_DEPLOYMENT_FILE_COUNT) {
        zipfile.close();
        rejectPromise(new ProvisioningError('TOO_MANY_FILES', `Deployment exceeds maximum ${MAX_DEPLOYMENT_FILE_COUNT} archive entries`, false));
        return;
      }

      let failed = false;
      const fail = (err: Error) => {
        if (failed) return;
        failed = true;
        zipfile.close();
        rejectPromise(err);
      };

      zipfile.on('error', (err) => fail(new ProvisioningError('INVALID_ZIP_ARCHIVE', err.message, false)));
      zipfile.on('end', () => {
        if (!failed) resolvePromise();
      });

      zipfile.on('entry', (entry) => {
        if (failed) return;

        // Check Unix symlink / special file bits in externalFileAttributes
        const unixMode = (entry.externalFileAttributes >>> 16) & 0o170000;
        if (unixMode === 0o120000 || (unixMode !== 0 && unixMode !== 0o100000 && unixMode !== 0o040000)) {
          fail(new ProvisioningError('UNSAFE_ZIP_ENTRY', `Symlink or special file rejected: ${entry.fileName}`, false));
          return;
        }

        let parsed: { normalized: string; isDirectory: boolean };
        try {
          parsed = normalizeAndValidateZipEntryPath(entry.fileName);
        } catch (err) {
          fail(err as Error);
          return;
        }

        if (!parsed.normalized) {
          zipfile.readEntry();
          return;
        }

        const lower = parsed.normalized.toLowerCase();
        if (seenLowerPaths.has(lower)) {
          fail(
            new ProvisioningError(
              'DUPLICATE_OR_CASE_COLLISION',
              `Duplicate or case-colliding path in ZIP: ${parsed.normalized}`,
              false,
            ),
          );
          return;
        }
        seenLowerPaths.add(lower);

        const targetPath = resolve(join(resolvedRoot, parsed.normalized));
        if (!targetPath.startsWith(resolvedRoot + sep)) {
          fail(new ProvisioningError('UNSAFE_ZIP_PATH', `Escaped staging root: ${parsed.normalized}`, false));
          return;
        }

        if (parsed.isDirectory) {
          mkdir(targetPath, { recursive: true })
            .then(() => zipfile.readEntry())
            .catch((e) => fail(e as Error));
          return;
        }

        fileCount++;
        if (fileCount > MAX_DEPLOYMENT_FILE_COUNT) {
          fail(
            new ProvisioningError(
              'TOO_MANY_FILES',
              `Deployment exceeds maximum ${MAX_DEPLOYMENT_FILE_COUNT} files`,
              false,
            ),
          );
          return;
        }

        if (lower === 'index.html') {
          hasIndexHtml = true;
        }

        mkdir(dirname(targetPath), { recursive: true })
          .then(() => {
            zipfile.openReadStream(entry, (streamErr, readStream) => {
              if (streamErr || !readStream) {
                fail(
                  new ProvisioningError(
                    'INVALID_ZIP_ENTRY',
                    streamErr?.message ?? 'Failed to read ZIP entry',
                    false,
                  ),
                );
                return;
              }

              const meter = new Transform({
                transform(chunk: Buffer, _enc, cb) {
                  extractedBytes += chunk.length;
                  if (extractedBytes > MAX_EXTRACTED_DEPLOYMENT_BYTES) {
                    cb(
                      new ProvisioningError(
                        'EXTRACTED_SIZE_EXCEEDED',
                        `Extracted deployment exceeded 50 MiB limit`,
                        false,
                      ),
                    );
                    return;
                  }
                  cb(null, chunk);
                },
              });

              const out = createWriteStream(targetPath, { flags: 'wx' });
              readStream.on('error', (e) => fail(e));
              meter.on('error', (e) => fail(e));
              out.on('error', (e) => fail(e));
              out.on('finish', () => zipfile.readEntry());
              readStream.pipe(meter).pipe(out);
            });
          })
          .catch((e) => fail(e as Error));
      });

      zipfile.readEntry();
    });
  });

  const requireIndexHtml = options?.requireIndexHtml !== false;
  if (requireIndexHtml && !hasIndexHtml) {
    throw new ProvisioningError(
      'MISSING_INDEX_HTML',
      'Static site archive must contain an index.html at the root',
      false,
    );
  }

  return { fileCount, extractedBytes, hasIndexHtml };
}

export interface DirectoryFileManifestEntry {
  path: string;
  sha256: string;
  sizeBytes: number;
}

export interface DirectoryFileManifest {
  manifestSha256: string;
  fileCount: number;
  files: DirectoryFileManifestEntry[];
}

export async function computeDirectoryFileManifest(dirPath: string): Promise<DirectoryFileManifest> {
  const root = resolve(dirPath);
  const files: DirectoryFileManifestEntry[] = [];

  async function walk(current: string): Promise<void> {
    const entries = await readdir(current, { withFileTypes: true });
    for (const entry of entries) {
      const full = join(current, entry.name);
      if (entry.isSymbolicLink()) {
        throw new ProvisioningError('UNSAFE_SYMLINK', `Symlink rejected in deployment directory: ${entry.name}`, false);
      }
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile()) {
        const buf = await readFile(full);
        const rel = full.slice(root.length + 1).replace(/\\/g, '/');
        files.push({
          path: rel,
          sha256: createHash('sha256').update(buf).digest('hex'),
          sizeBytes: buf.length,
        });
      }
    }
  }

  await walk(root);
  files.sort((a, b) => a.path.localeCompare(b.path));
  const overall = createHash('sha256');
  for (const f of files) {
    overall.update(f.path);
    overall.update('\0');
    overall.update(f.sha256);
    overall.update('\0');
  }
  return {
    manifestSha256: overall.digest('hex'),
    fileCount: files.length,
    files,
  };
}
