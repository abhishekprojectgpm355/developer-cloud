import { BadRequestException } from '@nestjs/common';

export const STUDIO_LIMITS = {
  POOL_MAX: 3,
  POOL_IDLE_MS: 15_000,
  CONNECT_TIMEOUT_MS: 5_000,
  STATEMENT_TIMEOUT_MS: 10_000,
  MAX_STATEMENT_TIMEOUT_MS: 15_000,
  LOCK_TIMEOUT_MS: 5_000,
  IDLE_IN_TX_TIMEOUT_MS: 15_000,
  MAX_SQL_ROWS: 500,
  MAX_EXPORT_ROWS: 1_000,
  MAX_IMPORT_ROWS: 500,
  MAX_IMPORT_BYTES: 1_048_576, // 1 MiB
  MAX_RESPONSE_BYTES: 2_000_000, // 2 MB
  MAX_CONCURRENT_QUERIES_PER_DB: 2,
  MAX_SQL_LENGTH: 32_768,
  MAX_HISTORY_ROWS: 100,
} as const;

export const ALLOWED_COLUMN_TYPES = new Set<string>([
  'text',
  'varchar(255)',
  'varchar(100)',
  'integer',
  'bigint',
  'smallint',
  'numeric',
  'double precision',
  'boolean',
  'date',
  'timestamp',
  'timestamptz',
  'uuid',
  'jsonb',
  'json',
  'bytea',
]);

export const ALLOWED_DEFAULT_KINDS = new Set<string>([
  'NONE',
  'NULL',
  'NOW',
  'CURRENT_DATE',
  'UUID_GEN',
  'TRUE',
  'FALSE',
  'LITERAL',
]);

export const SYSTEM_SCHEMAS = new Set<string>([
  'pg_catalog',
  'information_schema',
  'pg_toast',
]);

export function assertValidPgIdent(value: unknown, label = 'identifier'): string {
  if (typeof value !== 'string') {
    throw new BadRequestException(`${label} must be a string`);
  }
  const trimmed = value.trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,62}$/.test(trimmed)) {
    throw new BadRequestException(
      `Invalid ${label}: must start with a letter or underscore and contain only letters, digits, or underscores (max 63 chars)`,
    );
  }
  return trimmed;
}

export function quotePgIdent(ident: string): string {
  const valid = assertValidPgIdent(ident);
  return `"${valid.replace(/"/g, '""')}"`;
}

export function quotePgLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

export function formatValueForJson(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();
  if (Buffer.isBuffer(value)) return `\\x${value.toString('hex')}`;
  return value;
}

/**
 * Neutralizes spreadsheet formula injection (CSV/Excel) by prefixing leading
 * `=`, `+`, `-`, `@`, `\t`, `\r` with a single quote, then RFC-4180 quoting.
 */
export function escapeCsvCell(raw: unknown): string {
  if (raw === null || raw === undefined) return '';
  let text =
    typeof raw === 'object'
      ? raw instanceof Date
        ? raw.toISOString()
        : JSON.stringify(raw)
      : String(raw);

  if (/^[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function parseCsvText(csvText: string): { headers: string[]; rows: string[][] } {
  if (typeof csvText !== 'string' || csvText.trim().length === 0) {
    throw new BadRequestException('CSV content is empty');
  }
  if (Buffer.byteLength(csvText, 'utf8') > STUDIO_LIMITS.MAX_IMPORT_BYTES) {
    throw new BadRequestException(
      `CSV payload exceeds maximum size of ${STUDIO_LIMITS.MAX_IMPORT_BYTES} bytes`,
    );
  }

  const records: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  const input = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          currentField += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        currentField += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      currentRow.push(currentField);
      currentField = '';
    } else if (ch === '\r') {
      if (input[i + 1] === '\n') i += 1;
      currentRow.push(currentField);
      records.push(currentRow);
      currentRow = [];
      currentField = '';
    } else if (ch === '\n') {
      currentRow.push(currentField);
      records.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  if (inQuotes) {
    throw new BadRequestException('Malformed CSV: unclosed quoted field');
  }
  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    records.push(currentRow);
  }

  const nonEmpty = records.filter((row) => !(row.length === 1 && row[0] === ''));
  if (nonEmpty.length === 0) {
    throw new BadRequestException('CSV contains no header row');
  }
  const headers = nonEmpty[0].map((h) => h.trim());
  const rows = nonEmpty.slice(1);
  if (rows.length > STUDIO_LIMITS.MAX_IMPORT_ROWS) {
    throw new BadRequestException(
      `CSV row count (${rows.length}) exceeds maximum of ${STUDIO_LIMITS.MAX_IMPORT_ROWS} rows`,
    );
  }
  return { headers, rows };
}

export interface StudioTableColumnMeta {
  name: string;
  dataType: string;
  udtName: string;
  nullable: boolean;
  defaultValue: string | null;
  ordinalPosition: number;
  isIdentity: boolean;
  isPrimaryKey: boolean;
}

export interface StudioTableMeta {
  schema: string;
  name: string;
  type: 'TABLE' | 'VIEW';
  estimatedRows: number;
  sizeBytes: number;
  primaryKeyColumns: string[];
  uniqueKeyColumns: string[];
  writable: boolean;
  readOnlyReason: string | null;
  columns: StudioTableColumnMeta[];
  foreignKeys: Array<{
    constraintName: string;
    column: string;
    referencedSchema: string;
    referencedTable: string;
    referencedColumn: string;
  }>;
  indexes: Array<{
    name: string;
    isUnique: boolean;
    isPrimary: boolean;
    definition: string;
  }>;
}
