'use client';

import * as React from 'react';
import { AlertCircle, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  updateAuthSecurityPolicy,
  type AuthSecurityPolicyState,
} from '@/lib/app-auth-client';

interface SecurityPoliciesPanelProps {
  workspaceId: string;
  instanceId: string;
  policy: AuthSecurityPolicyState | null;
  canManageAdmin: boolean;
  onUpdated: (next: AuthSecurityPolicyState) => void;
}

export function SecurityPoliciesPanel({
  workspaceId,
  instanceId,
  policy,
  canManageAdmin,
  onUpdated,
}: SecurityPoliciesPanelProps) {
  const [form, setForm] = React.useState<AuthSecurityPolicyState | null>(policy);
  const [confirmLockoutRisk, setConfirmLockoutRisk] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (policy) setForm(policy);
  }, [policy]);

  if (!form) {
    return (
      <Card>
        <CardContent className="py-8 text-sm text-muted-foreground">
          Loading realm security policies...
        </CardContent>
      </Card>
    );
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateAuthSecurityPolicy(workspaceId, instanceId, {
        ...form,
        confirmLockoutRisk,
      });
      onUpdated(updated);
      setConfirmLockoutRisk(false);
      setNotice('Security policy updated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update security policy');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldCheck className="h-4 w-4 text-primary" />
          Application User Security Policies
        </CardTitle>
        <CardDescription>
          Controls end-user authentication in realm <code className="font-mono">{form.realmName}</code>. Developer Cloud platform admin MFA is managed separately.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSave} className="space-y-6 text-xs">
          {error && (
            <div className="flex items-center gap-2 rounded border border-destructive/50 bg-destructive/10 p-2.5 text-destructive">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
          {notice && (
            <div className="rounded border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-emerald-700 dark:text-emerald-300">
              {notice}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="space-y-1">
              <Label className="text-xs">Min Password Length (8–64)</Label>
              <Input
                type="number"
                min={8}
                max={64}
                value={form.passwordMinLength}
                onChange={(e) =>
                  setForm({ ...form, passwordMinLength: Number(e.target.value) || 8 })
                }
                disabled={!canManageAdmin}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Password History (0–12)</Label>
              <Input
                type="number"
                min={0}
                max={12}
                value={form.passwordHistoryCount}
                onChange={(e) =>
                  setForm({ ...form, passwordHistoryCount: Number(e.target.value) || 0 })
                }
                disabled={!canManageAdmin}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Brute Force Max Failures (3–50)</Label>
              <Input
                type="number"
                min={3}
                max={50}
                value={form.failureFactor}
                onChange={(e) =>
                  setForm({ ...form, failureFactor: Number(e.target.value) || 10 })
                }
                disabled={!canManageAdmin}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">SSO Idle Timeout (sec, 300–86400)</Label>
              <Input
                type="number"
                min={300}
                max={86400}
                value={form.ssoSessionIdleTimeoutSec}
                onChange={(e) =>
                  setForm({ ...form, ssoSessionIdleTimeoutSec: Number(e.target.value) || 1800 })
                }
                disabled={!canManageAdmin}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">SSO Max Lifespan (sec, 600–259200)</Label>
              <Input
                type="number"
                min={600}
                max={259200}
                value={form.ssoSessionMaxLifespanSec}
                onChange={(e) =>
                  setForm({ ...form, ssoSessionMaxLifespanSec: Number(e.target.value) || 36000 })
                }
                disabled={!canManageAdmin}
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Access Token Lifespan (sec, 60–3600)</Label>
              <Input
                type="number"
                min={60}
                max={3600}
                value={form.accessTokenLifespanSec}
                onChange={(e) =>
                  setForm({ ...form, accessTokenLifespanSec: Number(e.target.value) || 300 })
                }
                disabled={!canManageAdmin}
              />
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.passwordRequireUpper}
                onChange={(e) => setForm({ ...form, passwordRequireUpper: e.target.checked })}
                disabled={!canManageAdmin}
              />
              Require uppercase
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.passwordRequireLower}
                onChange={(e) => setForm({ ...form, passwordRequireLower: e.target.checked })}
                disabled={!canManageAdmin}
              />
              Require lowercase
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.passwordRequireDigit}
                onChange={(e) => setForm({ ...form, passwordRequireDigit: e.target.checked })}
                disabled={!canManageAdmin}
              />
              Require digit
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.passwordRequireSpecial}
                onChange={(e) => setForm({ ...form, passwordRequireSpecial: e.target.checked })}
                disabled={!canManageAdmin}
              />
              Require special char
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.registrationAllowed}
                onChange={(e) => setForm({ ...form, registrationAllowed: e.target.checked })}
                disabled={!canManageAdmin}
              />
              Allow self-registration
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.bruteForceProtected}
                onChange={(e) => setForm({ ...form, bruteForceProtected: e.target.checked })}
                disabled={!canManageAdmin}
              />
              Brute-force protection
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.verifyEmail}
                onChange={(e) => setForm({ ...form, verifyEmail: e.target.checked })}
                disabled={!canManageAdmin}
              />
              Require email verification
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={form.totpEnabled}
                onChange={(e) => setForm({ ...form, totpEnabled: e.target.checked })}
                disabled={!canManageAdmin}
              />
              Require TOTP MFA for new/all users
            </label>
          </div>

          {canManageAdmin && (
            <div className="space-y-3 border-t border-border pt-4">
              {(form.verifyEmail || form.totpEnabled) && (
                <label className="flex items-center gap-2 text-amber-600 dark:text-amber-400">
                  <input
                    type="checkbox"
                    checked={confirmLockoutRisk}
                    onChange={(e) => setConfirmLockoutRisk(e.target.checked)}
                  />
                  I confirm that enabling email verification or mandatory TOTP MFA may affect existing users.
                </label>
              )}
              <Button type="submit" size="sm" disabled={busy}>
                {busy ? 'Applying...' : 'Save Security Policy'}
              </Button>
            </div>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
