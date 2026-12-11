'use client';

import * as React from 'react';
import { AlertCircle, Mail, Monitor, RotateCcw, Save, Smartphone, Upload } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import {
  publishAuthEmailTemplates,
  restoreDefaultAuthEmailTemplates,
  rollbackAuthEmailTemplates,
  saveAuthEmailTemplatesDraft,
  type AuthEmailTemplatesConfig,
  type AuthEmailTemplatesState,
} from '@/lib/app-auth-client';

interface EmailTemplatesPanelProps {
  workspaceId: string;
  instanceId: string;
  state: AuthEmailTemplatesState | null;
  canWrite: boolean;
  canPublish: boolean;
  onUpdated: (next: AuthEmailTemplatesState) => void;
}

type TemplateKey = 'verifyEmail' | 'passwordReset' | 'executeActions';

export function EmailTemplatesPanel({
  workspaceId,
  instanceId,
  state,
  canWrite,
  canPublish,
  onUpdated,
}: EmailTemplatesPanelProps) {
  const [config, setConfig] = React.useState<AuthEmailTemplatesConfig | null>(
    state?.draft ?? null,
  );
  const [activeKind, setActiveKind] = React.useState<TemplateKey>('verifyEmail');
  const [viewport, setViewport] = React.useState<'desktop' | 'mobile'>('desktop');
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (state?.draft) setConfig(state.draft);
  }, [state]);

  if (!state || !config) {
    return (
      <Card>
        <CardContent className="py-8 text-sm text-muted-foreground">
          Loading Email Template Studio...
        </CardContent>
      </Card>
    );
  }

  const tpl = config[activeKind];
  const updateTpl = (patch: Partial<typeof tpl>) => {
    setConfig((prev) =>
      prev ? { ...prev, [activeKind]: { ...prev[activeKind], ...patch } } : prev,
    );
  };

  async function handleSaveDraft() {
    if (!config) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await saveAuthEmailTemplatesDraft(workspaceId, instanceId, config);
      onUpdated(next);
      setNotice('Email template draft saved.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save draft');
    } finally {
      setBusy(false);
    }
  }

  async function handlePublish() {
    if (!config) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await publishAuthEmailTemplates(workspaceId, instanceId, config);
      onUpdated(next);
      setNotice(`Published email templates v${next.version}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish email templates');
    } finally {
      setBusy(false);
    }
  }

  async function handleRollback() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await rollbackAuthEmailTemplates(workspaceId, instanceId);
      onUpdated(next);
      setNotice(`Rolled back email templates to v${next.version}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Rollback failed');
    } finally {
      setBusy(false);
    }
  }

  async function handleRestoreDefaults() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const next = await restoreDefaultAuthEmailTemplates(workspaceId, instanceId);
      onUpdated(next);
      setNotice('Restored default email templates.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Restore defaults failed');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-muted/30 px-4 py-3 text-xs">
        <div className="flex items-center gap-2">
          <Mail className="h-4 w-4 text-primary" />
          <span>{state.smtpStatusNote}</span>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant={state.smtpConfigured ? 'success' : 'warning'}>
            {state.smtpConfigured ? 'SMTP Configured' : 'Preview-Only (No SMTP)'}
          </Badge>
          <Badge variant="secondary">v{state.version}</Badge>
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded border border-destructive/50 bg-destructive/10 p-2.5 text-xs text-destructive">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {notice && (
        <div className="rounded border border-emerald-500/40 bg-emerald-500/10 p-2.5 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[400px_1fr]">
        <Card>
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Email Template Editor</CardTitle>
            <CardDescription>
              Plain text only — HTML tags and FreeMarker expressions are automatically escaped and blocked.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'verifyEmail', label: 'Verification' },
                  { id: 'passwordReset', label: 'Password Reset' },
                  { id: 'executeActions', label: 'Required Actions' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveKind(tab.id)}
                  className={`rounded px-2.5 py-1 font-medium ${
                    activeKind === tab.id
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-muted text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">App Name</Label>
                <Input
                  value={config.appName}
                  onChange={(e) => setConfig({ ...config, appName: e.target.value })}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Primary Color</Label>
                <Input
                  value={config.primaryColor}
                  onChange={(e) => setConfig({ ...config, primaryColor: e.target.value })}
                  className="h-8 font-mono text-xs"
                />
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-xs">Subject</Label>
              <Input
                value={tpl.subject}
                onChange={(e) => updateTpl({ subject: e.target.value })}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Heading</Label>
              <Input
                value={tpl.heading}
                onChange={(e) => updateTpl({ heading: e.target.value })}
                className="h-8 text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label className="text-xs">Body Text</Label>
              <textarea
                rows={3}
                value={tpl.body}
                onChange={(e) => updateTpl({ body: e.target.value })}
                className="w-full rounded-md border border-border bg-background p-2 text-xs"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-xs">Button Label</Label>
                <Input
                  value={tpl.buttonLabel}
                  onChange={(e) => updateTpl({ buttonLabel: e.target.value })}
                  className="h-8 text-xs"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs">Footer Text</Label>
                <Input
                  value={config.footerText}
                  onChange={(e) => setConfig({ ...config, footerText: e.target.value })}
                  className="h-8 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-2">
              {canWrite && (
                <Button type="button" size="sm" variant="outline" onClick={handleSaveDraft} disabled={busy}>
                  <Save className="mr-1.5 h-3.5 w-3.5" />
                  Save Draft
                </Button>
              )}
              {canPublish && (
                <>
                  <Button type="button" size="sm" onClick={handlePublish} disabled={busy}>
                    <Upload className="mr-1.5 h-3.5 w-3.5" />
                    Publish
                  </Button>
                  {state.hasPreviousVersion && (
                    <Button type="button" size="sm" variant="outline" onClick={handleRollback} disabled={busy}>
                      <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                      Rollback
                    </Button>
                  )}
                  <Button type="button" size="sm" variant="ghost" onClick={handleRestoreDefaults} disabled={busy}>
                    Restore Defaults
                  </Button>
                </>
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="lg:sticky lg:top-6 lg:h-fit">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-base">Live Email Preview</CardTitle>
              <CardDescription className="font-mono text-xs">
                Subject: {tpl.subject}
              </CardDescription>
            </div>
            <div className="flex rounded-md border border-border p-0.5">
              <button
                type="button"
                onClick={() => setViewport('desktop')}
                className={`rounded p-1.5 ${
                  viewport === 'desktop' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                }`}
                title="Desktop preview"
              >
                <Monitor className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => setViewport('mobile')}
                className={`rounded p-1.5 ${
                  viewport === 'mobile' ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
                }`}
                title="Mobile preview"
              >
                <Smartphone className="h-3.5 w-3.5" />
              </button>
            </div>
          </CardHeader>
          <CardContent>
            <div
              className="mx-auto rounded-lg p-6 transition-all"
              style={{
                maxWidth: viewport === 'mobile' ? '340px' : '100%',
                backgroundColor: config.backgroundColor,
                color: config.textColor,
              }}
            >
              <div
                className="mx-auto max-w-md overflow-hidden rounded-xl border border-white/10"
                style={{ backgroundColor: config.cardColor }}
              >
                <div className="border-b border-white/10 px-6 py-4 font-bold">
                  {config.appName}
                </div>
                <div className="space-y-4 px-6 py-5 text-sm">
                  <h4 className="text-lg font-semibold">{tpl.heading}</h4>
                  <p className="opacity-90">{tpl.body}</p>
                  <div>
                    <span
                      className="inline-block rounded-lg px-5 py-2.5 text-xs font-semibold text-white"
                      style={{ backgroundColor: config.primaryColor }}
                    >
                      {tpl.buttonLabel}
                    </span>
                  </div>
                  <p className="text-[11px] opacity-70">
                    Action link expires automatically per workspace security policy.
                  </p>
                </div>
                <div className="border-t border-white/10 px-6 py-3 text-[11px] opacity-70">
                  {config.footerText}
                </div>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
