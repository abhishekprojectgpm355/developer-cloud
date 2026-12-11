'use client';

import type { ReactNode } from 'react';
import { RefreshCw } from 'lucide-react';

export function AdminPageHeader({ title, description, children, onRefresh, loading, refreshLabel = 'Refresh' }: {
  title: string;
  description?: ReactNode;
  children?: ReactNode;
  onRefresh: () => void;
  loading?: boolean;
  refreshLabel?: string;
}) {
  return (
    <header className="landing-hero rounded-2xl px-5 py-6 sm:px-8 sm:py-8">
      {children}
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
          {description && <p className="mt-2 max-w-2xl break-words text-sm leading-relaxed text-[#b4c6cb]">{description}</p>}
        </div>
        <button type="button" className="landing-hero-action cursor-pointer disabled:cursor-wait disabled:opacity-60" onClick={onRefresh} disabled={loading}>
          <RefreshCw size={16} aria-hidden="true" className={loading ? 'animate-spin motion-reduce:animate-none' : undefined} />
          {loading ? 'Refreshing…' : refreshLabel}
        </button>
      </div>
    </header>
  );
}
