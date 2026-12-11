import type { ReactNode } from 'react';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { PublicFooter } from '@/components/public/public-footer';
import { PublicHeader } from '@/components/public/public-header';
import { serviceGuides } from '@/lib/service-guides';

const referenceLinks = [
  ['#quickstarts', 'Service quickstarts'],
  ['#api-auth', 'API authentication'],
  ['#sdk', 'TypeScript SDK'],
  ['#cli', 'Command-line tools'],
  ['#integration', 'Integration and error codes'],
];

export default function DocsLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <div className="product-wrap grid flex-1 gap-6 lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:gap-0">
        <aside className="pt-5 lg:sticky lg:top-[4.25rem] lg:max-h-[calc(100dvh-4.25rem)] lg:self-start lg:overflow-y-auto lg:border-r lg:border-border lg:py-8 lg:pr-4">
          <nav aria-label="Documentation navigation">
            <Link href="/docs" className="inline-flex px-3 py-1.5 text-base font-semibold hover:text-[var(--primary)]">Documentation</Link>
            <div className="mt-3 grid grid-cols-2 gap-x-2 gap-y-1 sm:grid-cols-3 lg:grid-cols-1">
              {referenceLinks.map(([hash, text]) => (
                <Link key={hash} href={`/docs${hash}`} className="rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">{text}</Link>
              ))}
            </div>
            <details className="mt-5 border-t border-border pt-3 lg:hidden">
              <summary className="cursor-pointer rounded-md px-3 py-2 text-sm font-semibold">Service guides</summary>
              <GuideLinks />
            </details>
            <div className="mt-5 hidden border-t border-border pt-4 lg:block">
              <p className="px-3 text-sm font-semibold">Service guides</p>
              <GuideLinks />
            </div>
          </nav>
        </aside>
        <main id="docs-content" className="min-w-0 pb-16 lg:px-8 lg:pt-9">{children}</main>
      </div>
      <PublicFooter />
    </div>
  );
}

function GuideLinks() {
  return (
    <ul className="mt-2 space-y-0.5">
      {serviceGuides.map(({ id, title }) => (
        <li key={id}>
          <Link href={`/docs/guides/${id}`} className="block rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">{title}</Link>
        </li>
      ))}
      <li>
        <a href="/api/v1/openapi.json" className="flex items-center gap-2 rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted hover:text-foreground">
          OpenAPI JSON <ArrowUpRight size={13} aria-hidden="true" />
        </a>
      </li>
    </ul>
  );
}
