import { execFileSync } from 'node:child_process';
import { chmod, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';

export interface CliConfig {
  baseUrl: string;
  workspaceId?: string;
}

const CONFIG_DIR = join(homedir(), '.devcloud');
const CONFIG_FILE = join(CONFIG_DIR, 'config.json');
const CRED_FILE = join(CONFIG_DIR, 'credentials.enc');

export async function loadCliConfig(): Promise<CliConfig> {
  try {
    const raw = await readFile(CONFIG_FILE, 'utf8');
    const parsed = JSON.parse(raw) as Partial<CliConfig>;
    return {
      baseUrl: parsed.baseUrl || process.env.DEVCLOUD_BASE_URL || 'http://127.0.0.1:3000',
      workspaceId: process.env.DEVCLOUD_WORKSPACE_ID || parsed.workspaceId,
    };
  } catch {
    return {
      baseUrl: process.env.DEVCLOUD_BASE_URL || 'http://127.0.0.1:3000',
      workspaceId: process.env.DEVCLOUD_WORKSPACE_ID,
    };
  }
}

export async function saveCliConfig(cfg: CliConfig): Promise<void> {
  await mkdir(CONFIG_DIR, { recursive: true });
  await writeFile(CONFIG_FILE, JSON.stringify(cfg, null, 2), 'utf8');
}

export async function saveApiKey(apiKey: string): Promise<'dpapi' | 'file-0600'> {
  await mkdir(CONFIG_DIR, { recursive: true });
  if (process.platform === 'win32') {
    const ps = [
      'Add-Type -AssemblyName System.Security',
      `$b = [Text.Encoding]::UTF8.GetBytes('${apiKey.replace(/'/g, "''")}')`,
      '$p = [Security.Cryptography.ProtectedData]::Protect($b, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)',
      '[Convert]::ToBase64String($p)',
    ].join('; ');
    const encrypted = execFileSync('powershell', ['-NoProfile', '-Command', ps], {
      encoding: 'utf8',
    }).trim();
    await writeFile(CRED_FILE, encrypted, 'utf8');
    return 'dpapi';
  }
  await writeFile(CRED_FILE, apiKey, { encoding: 'utf8', mode: 0o600 });
  await chmod(CRED_FILE, 0o600).catch(() => undefined);
  return 'file-0600';
}

export async function loadApiKey(): Promise<string | null> {
  const envKey = process.env.DEVCLOUD_API_KEY?.trim();
  if (envKey) return envKey;
  try {
    const raw = (await readFile(CRED_FILE, 'utf8')).trim();
    if (!raw) return null;
    if (process.platform === 'win32') {
      const ps = [
        'Add-Type -AssemblyName System.Security',
        `$p = [Convert]::FromBase64String('${raw.replace(/'/g, "''")}')`,
        '$b = [Security.Cryptography.ProtectedData]::Unprotect($p, $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)',
        '[Text.Encoding]::UTF8.GetString($b)',
      ].join('; ');
      return execFileSync('powershell', ['-NoProfile', '-Command', ps], {
        encoding: 'utf8',
      }).trim();
    }
    return raw;
  } catch {
    return null;
  }
}

export async function clearApiKey(): Promise<void> {
  await rm(CRED_FILE, { force: true });
}
