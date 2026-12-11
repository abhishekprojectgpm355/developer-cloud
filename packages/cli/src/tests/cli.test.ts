import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';

const binPath = join(__dirname, '..', 'bin.js');

test('CLI prints help and version and exits nonzero on unknown command', () => {
  const help = execFileSync('node', [binPath, '--help'], { encoding: 'utf8' });
  assert.ok(help.includes('Developer Cloud CLI'));
  assert.ok(help.includes('containers deploy'));

  const ver = execFileSync('node', [binPath, '--version'], { encoding: 'utf8' }).trim();
  assert.equal(ver, '0.1.0');

  assert.throws(() => {
    execFileSync('node', [binPath, 'unknown', 'cmd'], {
      env: { ...process.env, DEVCLOUD_API_KEY: 'dcloud_live_abcdef123456_AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' },
      stdio: 'pipe',
    });
  });
});
