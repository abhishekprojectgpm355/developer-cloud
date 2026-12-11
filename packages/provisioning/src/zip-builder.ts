import { deflateRawSync } from 'node:zlib';

const MAX_ZIP_FILES = 100;
const MAX_ZIP_UNCOMPRESSED_BYTES = 5 * 1024 * 1024; // 5 MiB

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function validateZipEntryPath(rawPath: string): string {
  const clean = rawPath.trim();
  if (!clean || clean.length > 240) {
    throw new Error(`Invalid archive entry path length: "${rawPath}"`);
  }
  if (clean.startsWith('/') || clean.includes('\\') || clean.includes('\0')) {
    throw new Error(`Forbidden characters in archive path: "${rawPath}"`);
  }
  const segments = clean.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      throw new Error(`Path traversal or empty segment in archive path: "${rawPath}"`);
    }
  }
  return clean;
}

export interface ZipEntryInput {
  path: string;
  content: string | Buffer;
}

/**
 * Builds a standard DEFLATE-compressed ZIP archive with path-traversal and size guards.
 */
export function buildSafeZipArchive(entries: ZipEntryInput[]): Buffer {
  if (entries.length === 0 || entries.length > MAX_ZIP_FILES) {
    throw new Error(`Archive must contain between 1 and ${MAX_ZIP_FILES} files`);
  }

  let totalUncompressed = 0;
  const seen = new Set<string>();
  const localChunks: Buffer[] = [];
  const centralChunks: Buffer[] = [];
  let offset = 0;

  for (const entry of entries) {
    const safePath = validateZipEntryPath(entry.path);
    if (seen.has(safePath)) {
      throw new Error(`Duplicate archive entry path: "${safePath}"`);
    }
    seen.add(safePath);

    const rawBuf = typeof entry.content === 'string' ? Buffer.from(entry.content, 'utf8') : entry.content;
    totalUncompressed += rawBuf.length;
    if (totalUncompressed > MAX_ZIP_UNCOMPRESSED_BYTES) {
      throw new Error(`Archive exceeds maximum uncompressed size of ${MAX_ZIP_UNCOMPRESSED_BYTES} bytes`);
    }

    const compressed = deflateRawSync(rawBuf);
    const crc = crc32(rawBuf);
    const nameBuf = Buffer.from(safePath, 'utf8');

    // Local file header (30 bytes + filename)
    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 flag
    localHeader.writeUInt16LE(8, 8); // DEFLATE
    localHeader.writeUInt16LE(0, 10); // mod time
    localHeader.writeUInt16LE(0x5421, 12); // mod date
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(compressed.length, 18);
    localHeader.writeUInt32LE(rawBuf.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);
    nameBuf.copy(localHeader, 30);

    localChunks.push(localHeader, compressed);

    // Central directory header (46 bytes + filename)
    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x5421, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(rawBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE(0, 38);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);

    centralChunks.push(central);
    offset += localHeader.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralChunks);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localChunks, centralDir, eocd]);
}
