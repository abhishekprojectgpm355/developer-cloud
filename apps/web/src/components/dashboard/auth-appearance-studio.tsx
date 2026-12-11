'use client';

import * as React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  Laptop,
  RotateCcw,
  Save,
  Smartphone,
  Sparkles,
  Upload,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { ErrorState } from '@/components/ui/state-panel';
import {
  getAuthAppearance,
  publishAuthAppearance,
  restoreAuthAppearanceDefaults,
  rollbackAuthAppearance,
  saveAuthAppearanceDraft,
  uploadAuthBrandingAsset,
  type AuthAppearanceConfig,
  type AuthAppearanceResponse,
} from '@/lib/app-auth-client';

type PreviewScreen = 'login' | 'register' | 'reset' | 'mfa';

function hexToRgb(hex: string): [number, number, number] | null {
  if (!/^#[0-9A-Fa-f]{6}$/.test(hex)) return null;
  return [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
}

function relativeLuminance(rgb: [number, number, number]): number {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(hexA: string, hexB: string): number | null {
  const a = hexToRgb(hexA);
  const b = hexToRgb(hexB);
  if (!a || !b) return null;
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function radiusPx(r: AuthAppearanceConfig['buttonRadius']): string {
  switch (r) {
    case 'sharp':
      return '4px';
    case 'md':
      return '8px';
    case 'lg':
      return '12px';
    case 'full':
      return '9999px';
  }
}

export function AuthAppearanceStudio({
  workspaceId,
  instanceId,
  canManage,
  firstClientId,
  firstRedirectUri,
}: {
  workspaceId: string;
  instanceId: string;
  canManage: boolean;
  firstClientId?: string;
  firstRedirectUri?: string;
}) {
  const [data, setData] = React.useState<AuthAppearanceResponse | null>(null);
  const [draft, setDraft] = React.useState<AuthAppearanceConfig | null>(null);
  const [loading, setLoading] = React.useState(true);
  const [busy, setBusy] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [notice, setNotice] = React.useState<string | null>(null);
  const [previewScreen, setPreviewScreen] = React.useState<PreviewScreen>('login');
  const [previewViewport, setPreviewViewport] = React.useState<'desktop' | 'mobile'>('desktop');
  const [localLogoUrl, setLocalLogoUrl] = React.useState<string | null>(null);

  const load = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await getAuthAppearance(workspaceId, instanceId);
      setData(res);
      setDraft(res.draftConfig);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load appearance settings.');
    } finally {
      setLoading(false);
    }
  }, [workspaceId, instanceId]);

  React.useEffect(() => {
    void load();
  }, [load]);

  if (loading) {
    return (
      <div className="grid gap-6 lg:grid-cols-2">
        <Skeleton className="h-[540px] w-full" />
        <Skeleton className="h-[540px] w-full" />
      </div>
    );
  }

  if (!data || !draft) {
    return <ErrorState message={error ?? 'Appearance configuration unavailable.'} onRetry={() => void load()} />;
  }

  const textContrast = contrastRatio(draft.textColor, draft.cardBackgroundColor);
  const btnContrast = contrastRatio('#FFFFFF', draft.primaryColor);
  const liveLoginUrl =
    firstClientId && firstRedirectUri
      ? `${data.issuerUrl}/protocol/openid-connect/auth?client_id=${encodeURIComponent(firstClientId)}&redirect_uri=${encodeURIComponent(firstRedirectUri)}&response_type=code&scope=openid`
      : `${data.issuerUrl}/account`;

  async function handleSaveDraft() {
    if (!draft) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await saveAuthAppearanceDraft(workspaceId, instanceId, draft);
      setDraft(res.draftConfig);
      setNotice('Draft saved. Active login pages will not change until you publish.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save draft.');
    } finally {
      setBusy(false);
    }
  }

  async function handlePublish() {
    if (!draft) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await publishAuthAppearance(workspaceId, instanceId, draft);
      setNotice(`Published v${res.version} to login appearance.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to publish appearance.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRestoreDefaults() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await restoreAuthAppearanceDefaults(workspaceId, instanceId);
      setDraft(res.draftConfig);
      setLocalLogoUrl(null);
      setNotice('Draft restored to defaults. Click Publish to apply changes.');
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to restore defaults.');
    } finally {
      setBusy(false);
    }
  }

  async function handleRollback() {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const res = await rollbackAuthAppearance(workspaceId, instanceId);
      setNotice(`Rolled back and published v${res.version}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to rollback appearance.');
    } finally {
      setBusy(false);
    }
  }

  async function handleUpload(kind: 'LOGO' | 'FAVICON', e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !draft) return;
    setBusy(true);
    setError(null);
    try {
      const asset = await uploadAuthBrandingAsset(workspaceId, instanceId, kind, file);
      if (kind === 'LOGO') {
        setLocalLogoUrl(URL.createObjectURL(file));
        setDraft({ ...draft, logoAssetId: asset.id, presetId: 'custom' });
      } else {
        setDraft({ ...draft, faviconAssetId: asset.id, presetId: 'custom' });
      }
      setNotice(`${kind === 'LOGO' ? 'Logo' : 'Favicon'} uploaded (${asset.width}×${asset.height}). Save draft or Publish.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Asset upload failed.');
    } finally {
      setBusy(false);
    }
  }

  const previewLogoSrc =
    localLogoUrl ??
    (draft.logoAssetId && data.publishedConfig?.logoAssetId === draft.logoAssetId
      ? `/api/v1/public/auth-branding/${data.instanceId}/${draft.logoAssetId}`
      : null);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted-foreground)]">
          <Badge variant={data.publishedConfig ? 'success' : 'secondary'}>
            {data.publishedConfig ? `Published v${data.version}` : 'Not yet published'}
          </Badge>
          {data.updatedAt && <span>Updated {new Date(data.updatedAt).toLocaleString()}</span>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <a href={liveLoginUrl} target="_blank" rel="noreferrer">
            <Button variant="outline" size="sm">
              <ExternalLink className="h-3.5 w-3.5" />
              Open Published Login
            </Button>
          </a>
          {canManage && (
            <>
              <Button variant="outline" size="sm" disabled={busy} onClick={handleRestoreDefaults}>
                Restore Defaults
              </Button>
              {data.previousConfig && (
                <Button variant="outline" size="sm" disabled={busy} onClick={handleRollback}>
                  <RotateCcw className="h-3.5 w-3.5" />
                  Rollback Previous
                </Button>
              )}
              <Button variant="outline" size="sm" disabled={busy} onClick={handleSaveDraft}>
                <Save className="h-3.5 w-3.5" />
                Save Draft
              </Button>
              <Button size="sm" disabled={busy} onClick={handlePublish}>
                <Sparkles className="h-3.5 w-3.5" />
                {busy ? 'Publishing...' : 'Publish'}
              </Button>
            </>
          )}
        </div>
      </div>

      {error && <ErrorState message={error} />}
      {notice && (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-500">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{notice}</span>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-12">
        {/* Left: Editor Controls */}
        <div className="space-y-4 xl:col-span-5">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Theme Presets</CardTitle>
              <CardDescription>Select a built-in preset, then customize any token below.</CardDescription>
            </CardHeader>
            <CardContent className="grid gap-2 sm:grid-cols-2">
              {data.presets.map((preset) => {
                const active = draft.presetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={!canManage}
                    onClick={() =>
                      setDraft({
                        ...draft,
                        ...preset.config,
                        presetId: preset.id,
                      })
                    }
                    className={`flex items-center gap-2.5 rounded-lg border p-2.5 text-left text-xs transition-colors ${
                      active
                        ? 'border-[var(--primary)] bg-[var(--primary)]/10'
                        : 'border-[var(--border)] hover:bg-[var(--muted)]/40'
                    }`}
                  >
                    <span
                      className="h-5 w-5 shrink-0 rounded-md border border-white/20"
                      style={{ backgroundColor: preset.config.primaryColor }}
                    />
                    <div className="min-w-0">
                      <div className="truncate font-medium text-[var(--foreground)]">{preset.name}</div>
                      <div className="truncate text-[11px] text-[var(--muted-foreground)]">{preset.config.appearanceMode} · {preset.config.layout}</div>
                    </div>
                  </button>
                );
              })}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Branding &amp; Colors</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4 text-xs">
              <div className="space-y-1.5">
                <Label htmlFor="app-name">Application Display Name</Label>
                <Input
                  id="app-name"
                  disabled={!canManage}
                  value={draft.appName}
                  onChange={(e) => setDraft({ ...draft, appName: e.target.value, presetId: 'custom' })}
                />
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label>Logo (PNG/JPEG/WebP, max 512 KiB)</Label>
                  <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-dashed border-[var(--border)] px-3 py-2 hover:bg-[var(--muted)]/40">
                    <Upload className="h-3.5 w-3.5" />
                    <span>{draft.logoAssetId ? 'Replace Logo' : 'Upload Logo'}</span>
                    <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={!canManage || busy} onChange={(e) => void handleUpload('LOGO', e)} />
                  </label>
                </div>
                <div className="space-y-1.5">
                  <Label>Favicon (PNG/JPEG/WebP)</Label>
                  <label className="flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-dashed border-[var(--border)] px-3 py-2 hover:bg-[var(--muted)]/40">
                    <Upload className="h-3.5 w-3.5" />
                    <span>{draft.faviconAssetId ? 'Replace Favicon' : 'Upload Favicon'}</span>
                    <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={!canManage || busy} onChange={(e) => void handleUpload('FAVICON', e)} />
                  </label>
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                {(
                  [
                    ['primaryColor', 'Primary Color'],
                    ['backgroundColor', 'Background Color'],
                    ['cardBackgroundColor', 'Card Surface Color'],
                    ['textColor', 'Text Color'],
                  ] as const
                ).map(([field, label]) => (
                  <div key={field} className="space-y-1">
                    <Label htmlFor={field}>{label}</Label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        aria-label={`${label} picker`}
                        disabled={!canManage}
                        value={/^#[0-9A-Fa-f]{6}$/.test(draft[field]) ? draft[field] : '#2563EB'}
                        onChange={(e) => setDraft({ ...draft, [field]: e.target.value.toUpperCase(), presetId: 'custom' })}
                        className="h-9 w-10 shrink-0 cursor-pointer rounded border border-[var(--border)] bg-transparent p-0.5"
                      />
                      <Input
                        id={field}
                        disabled={!canManage}
                        value={draft[field]}
                        onChange={(e) => setDraft({ ...draft, [field]: e.target.value, presetId: 'custom' })}
                        className="font-mono uppercase"
                      />
                    </div>
                  </div>
                ))}
              </div>

              {((textContrast !== null && textContrast < 4.5) || (btnContrast !== null && btnContrast < 3.0)) && (
                <div className="flex items-start gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-500">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <div>
                    {textContrast !== null && textContrast < 4.5 && (
                      <div>Text/Card contrast is {textContrast.toFixed(2)}:1 (recommended &ge; 4.5:1).</div>
                    )}
                    {btnContrast !== null && btnContrast < 3.0 && (
                      <div>Primary button contrast with white text is {btnContrast.toFixed(2)}:1 (recommended &ge; 3.0:1).</div>
                    )}
                  </div>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="btn-radius">Button Radius</Label>
                  <select
                    id="btn-radius"
                    disabled={!canManage}
                    value={draft.buttonRadius}
                    onChange={(e) => setDraft({ ...draft, buttonRadius: e.target.value as AuthAppearanceConfig['buttonRadius'], presetId: 'custom' })}
                    className="h-9 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-xs"
                  >
                    <option value="sharp">Sharp (4px)</option>
                    <option value="md">Rounded (8px)</option>
                    <option value="lg">Soft (12px)</option>
                    <option value="full">Pill (Full)</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="app-mode">Appearance</Label>
                  <select
                    id="app-mode"
                    disabled={!canManage}
                    value={draft.appearanceMode}
                    onChange={(e) => setDraft({ ...draft, appearanceMode: e.target.value as AuthAppearanceConfig['appearanceMode'], presetId: 'custom' })}
                    className="h-9 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-xs"
                  >
                    <option value="dark">Dark</option>
                    <option value="light">Light</option>
                    <option value="system">System</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="app-layout">Layout</Label>
                  <select
                    id="app-layout"
                    disabled={!canManage}
                    value={draft.layout}
                    onChange={(e) => setDraft({ ...draft, layout: e.target.value as AuthAppearanceConfig['layout'], presetId: 'custom' })}
                    className="h-9 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-xs"
                  >
                    <option value="centered">Centered</option>
                    <option value="split">Split Screen</option>
                  </select>
                </div>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Copy &amp; Links</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="login-title">Login Title</Label>
                  <Input id="login-title" disabled={!canManage} value={draft.loginTitle} onChange={(e) => setDraft({ ...draft, loginTitle: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="reg-title">Registration Title</Label>
                  <Input id="reg-title" disabled={!canManage} value={draft.registerTitle} onChange={(e) => setDraft({ ...draft, registerTitle: e.target.value })} />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="login-desc">Login Description</Label>
                <Input id="login-desc" disabled={!canManage} value={draft.loginDescription} onChange={(e) => setDraft({ ...draft, loginDescription: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="reg-desc">Registration Description</Label>
                <Input id="reg-desc" disabled={!canManage} value={draft.registerDescription} onChange={(e) => setDraft({ ...draft, registerDescription: e.target.value })} />
              </div>
              <div className="space-y-1">
                <Label htmlFor="footer-text">Footer Text</Label>
                <Input id="footer-text" disabled={!canManage} value={draft.footerText} onChange={(e) => setDraft({ ...draft, footerText: e.target.value })} />
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="privacy-url">Privacy Policy URL</Label>
                  <Input id="privacy-url" placeholder="https://..." disabled={!canManage} value={draft.privacyPolicyUrl} onChange={(e) => setDraft({ ...draft, privacyPolicyUrl: e.target.value })} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="terms-url">Terms of Service URL</Label>
                  <Input id="terms-url" placeholder="https://..." disabled={!canManage} value={draft.termsOfServiceUrl} onChange={(e) => setDraft({ ...draft, termsOfServiceUrl: e.target.value })} />
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right: Live Preview */}
        <div className="xl:col-span-7">
          <Card className="sticky top-4">
            <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
              <div>
                <CardTitle className="text-base">Hosted Login Preview</CardTitle>
                <CardDescription>Live preview of your hosted sign-in page.</CardDescription>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-md border border-[var(--border)] p-0.5 text-xs">
                  {(
                    [
                      ['login', 'Login'],
                      ['register', 'Register'],
                      ['reset', 'Reset'],
                      ['mfa', 'MFA'],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setPreviewScreen(id)}
                      className={`rounded px-2.5 py-1 ${previewScreen === id ? 'bg-[var(--primary)] text-[var(--primary-foreground)]' : 'text-[var(--muted-foreground)]'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="inline-flex rounded-md border border-[var(--border)] p-0.5 text-xs">
                  <button
                    type="button"
                    aria-label="Desktop preview"
                    onClick={() => setPreviewViewport('desktop')}
                    className={`rounded p-1.5 ${previewViewport === 'desktop' ? 'bg-[var(--muted)] text-[var(--foreground)]' : 'text-[var(--muted-foreground)]'}`}
                  >
                    <Laptop className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Mobile preview"
                    onClick={() => setPreviewViewport('mobile')}
                    className={`rounded p-1.5 ${previewViewport === 'mobile' ? 'bg-[var(--muted)] text-[var(--foreground)]' : 'text-[var(--muted-foreground)]'}`}
                  >
                    <Smartphone className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              <div
                className="mx-auto flex min-h-[480px] flex-col justify-between overflow-hidden rounded-xl border border-[var(--border)] p-6 transition-all"
                style={{
                  maxWidth: previewViewport === 'mobile' ? '390px' : '100%',
                  backgroundColor: draft.backgroundColor,
                  color: draft.textColor,
                }}
              >
                <div
                  className={`my-auto mx-auto w-full ${
                    draft.layout === 'split' && previewViewport === 'desktop'
                      ? 'grid max-w-3xl grid-cols-2 items-center gap-6'
                      : 'max-w-sm'
                  }`}
                >
                  {draft.layout === 'split' && previewViewport === 'desktop' && (
                    <div
                      className="space-y-3 rounded-xl border p-5"
                      style={{ borderColor: 'rgba(148,163,184,0.22)' }}
                    >
                      <div className="flex items-center gap-2.5 font-semibold">
                        {previewLogoSrc ? (
                          <img src={previewLogoSrc} alt={draft.appName} className="h-8 w-8 rounded-md object-contain" />
                        ) : (
                          <span
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-sm font-bold text-white"
                            style={{ backgroundColor: draft.primaryColor }}
                          >
                            {draft.appName.slice(0, 1).toUpperCase()}
                          </span>
                        )}
                        <span>{draft.appName}</span>
                      </div>
                      <div className="text-lg font-bold">
                        {previewScreen === 'register' ? draft.registerTitle : draft.loginTitle}
                      </div>
                      <div className="text-xs opacity-75">
                        {previewScreen === 'register' ? draft.registerDescription : draft.loginDescription}
                      </div>
                    </div>
                  )}

                  <div
                    className="rounded-xl border p-6 shadow-xl"
                    style={{
                      backgroundColor: draft.cardBackgroundColor,
                      borderColor: 'rgba(148,163,184,0.22)',
                    }}
                  >
                    <div className="mb-4 flex items-center gap-2.5 font-semibold">
                      {previewLogoSrc ? (
                        <img src={previewLogoSrc} alt={draft.appName} className="h-8 w-8 rounded-md object-contain" />
                      ) : (
                        <span
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-sm font-bold text-white"
                          style={{ backgroundColor: draft.primaryColor }}
                        >
                          {draft.appName.slice(0, 1).toUpperCase()}
                        </span>
                      )}
                      <span>{draft.appName}</span>
                    </div>

                    <div className="mb-1 text-lg font-bold">
                      {previewScreen === 'login' && draft.loginTitle}
                      {previewScreen === 'register' && draft.registerTitle}
                      {previewScreen === 'reset' && 'Forgot Your Password?'}
                      {previewScreen === 'mfa' && 'Mobile Authenticator Setup'}
                    </div>
                    <div className="mb-4 text-xs opacity-75">
                      {previewScreen === 'login' && draft.loginDescription}
                      {previewScreen === 'register' && draft.registerDescription}
                      {previewScreen === 'reset' && 'Enter your email address to receive reset instructions.'}
                      {previewScreen === 'mfa' && 'Enter the 6-digit one-time code from your authenticator app.'}
                    </div>

                    <div className="space-y-3 text-xs">
                      {previewScreen === 'register' && (
                        <div>
                          <div className="mb-1 font-medium">Full Name</div>
                          <input disabled placeholder="Ada Lovelace" className="w-full rounded-md border border-slate-500/30 bg-black/15 px-3 py-2 text-xs" />
                        </div>
                      )}
                      <div>
                        <div className="mb-1 font-medium">
                          {previewScreen === 'mfa' ? 'One-time code' : 'Email'}
                        </div>
                        <input
                          disabled
                          placeholder={previewScreen === 'mfa' ? '123 456' : 'student@example.com'}
                          className="w-full rounded-md border border-slate-500/30 bg-black/15 px-3 py-2 text-xs"
                        />
                      </div>
                      {(previewScreen === 'login' || previewScreen === 'register') && (
                        <div>
                          <div className="mb-1 font-medium">Password</div>
                          <input disabled type="password" value="••••••••••••" readOnly className="w-full rounded-md border border-slate-500/30 bg-black/15 px-3 py-2 text-xs" />
                        </div>
                      )}
                      <button
                        type="button"
                        disabled
                        className="w-full py-2.5 text-xs font-semibold text-white"
                        style={{
                          backgroundColor: draft.primaryColor,
                          borderRadius: radiusPx(draft.buttonRadius),
                        }}
                      >
                        {previewScreen === 'login' && 'Sign In'}
                        {previewScreen === 'register' && 'Register'}
                        {previewScreen === 'reset' && 'Submit'}
                        {previewScreen === 'mfa' && 'Verify Code'}
                      </button>
                    </div>
                  </div>
                </div>

                {(draft.footerText || draft.privacyPolicyUrl || draft.termsOfServiceUrl) && (
                  <div className="mt-6 flex flex-wrap justify-center gap-3 text-[11px] opacity-75">
                    {draft.footerText && <span>{draft.footerText}</span>}
                    {draft.privacyPolicyUrl && <span className="underline">Privacy Policy</span>}
                    {draft.termsOfServiceUrl && <span className="underline">Terms of Service</span>}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
