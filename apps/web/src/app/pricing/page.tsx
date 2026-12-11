import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { PublicFooter } from '@/components/public/public-footer';
import { PublicHeader } from '@/components/public/public-header';
import { FREE_PLAN_SPEC } from '@/lib/free-plan';

export const metadata: Metadata = { title: 'Pricing | Developer Cloud' };

export default function PricingPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main className="flex-1">
        <section className="landing-hero">
          <div className="product-wrap py-14 sm:py-20">
            <h1 className="landing-title">Pricing</h1>
            <p className="mt-4 text-base text-[#b4c6cb]">Workspace quotas for local preview.</p>
          </div>
        </section>
        <div className="product-wrap grid items-start gap-5 py-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1.7fr)] sm:py-14">
          <section className="landing-card">
            <h2 className="text-lg font-semibold">Free workspace</h2>
            <p className="mt-3 text-4xl font-semibold tracking-tight">
              {FREE_PLAN_SPEC.priceLabel} <span className="text-sm font-normal text-muted-foreground">/ month</span>
            </p>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">Up to {FREE_PLAN_SPEC.maxTotalResources} active resources per workspace.</p>
            <Link href="/signup" className="product-action product-action-primary mt-6">
              Create account <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </section>
          <section className="landing-card">
            <h2 className="text-lg font-semibold">Included service quotas</h2>
            <dl className="mt-4 divide-y divide-border">
              {FREE_PLAN_SPEC.services.map((item) => (
                <div key={item.key} className="grid gap-1 py-3 text-sm sm:grid-cols-[1fr_1.4fr] sm:gap-3">
                  <dt className="font-medium">{item.title}</dt>
                  <dd className="text-muted-foreground">{item.quota}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
