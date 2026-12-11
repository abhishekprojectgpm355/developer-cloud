import Link from 'next/link';
import { Cloud } from 'lucide-react';

export function PublicFooter() {
  return (
    <footer className="border-t border-[var(--border)] bg-[var(--card)]/40">
      <div className="product-wrap flex flex-col gap-5 py-8 text-sm text-[var(--muted-foreground)] sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex items-center gap-2">
          <Cloud className="h-4 w-4 text-[var(--primary)]" />
          <span>Developer Cloud</span>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap items-center gap-4">
          <Link href="/services" className="hover:text-[var(--foreground)]">Services</Link>
          <Link href="/templates" className="hover:text-[var(--foreground)]">Templates</Link>
          <Link href="/pricing" className="hover:text-[var(--foreground)]">Pricing</Link>
          <Link href="/docs" className="hover:text-[var(--foreground)]">Docs</Link>
          <Link href="/status" className="hover:text-[var(--foreground)]">Status</Link>
          <Link href="/support" className="hover:text-[var(--foreground)]">Support</Link>
          <Link href="/legal" className="hover:text-[var(--foreground)]">Legal</Link>
        </nav>
      </div>
    </footer>
  );
}

