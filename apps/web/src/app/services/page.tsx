import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowUpRight } from 'lucide-react';
import { PublicFooter } from '@/components/public/public-footer';
import { PublicHeader } from '@/components/public/public-header';
import { getServiceIcon } from '@/components/public/service-icons';
import { CLOUD_SERVICES_CATALOG } from '@/lib/services-catalog';

export const metadata: Metadata = { title: 'Cloud Services | Developer Cloud' };
const categories = Array.from(new Set(CLOUD_SERVICES_CATALOG.map((service) => service.category)));
const categoryId = (category: string) => category.toLowerCase().replace(/[^a-z]+/g, '-');

export default function ServicesCatalogPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main className="flex-1">
        <div className="landing-hero">
          <div className="product-wrap py-14 sm:py-20">
            <h1 className="landing-title">Cloud services</h1>
            <p className="mt-4 max-w-xl text-base leading-relaxed text-[#b4c6cb]">
              Find the services you need to deploy, connect, and operate your applications.
            </p>
          </div>
        </div>
        <div className="product-wrap grid gap-8 py-10 sm:py-14 lg:grid-cols-[11rem_minmax(0,1fr)] lg:gap-12">
          <nav aria-label="Service categories" className="flex flex-wrap gap-2 lg:sticky lg:top-24 lg:flex-col lg:items-start lg:self-start">
            {categories.map((category) => (
              <a key={category} href={`#${categoryId(category)}`} className="rounded-lg border border-border px-3 py-2 text-sm font-medium hover:bg-muted lg:border-transparent">
                {category}
              </a>
            ))}
          </nav>
          <div className="space-y-9">
            {categories.map((category) => (
              <section id={categoryId(category)} className="scroll-mt-24 space-y-4" key={category}>
                <h2 className="text-xl font-semibold tracking-tight">{category}</h2>
                <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {CLOUD_SERVICES_CATALOG.filter((service) => service.category === category).map((service) => {
                    const Icon = getServiceIcon(service.slug);
                    return (
                      <li key={service.slug}>
                        <Link href={`/services/${service.slug}`} className="landing-card block h-full">
                          <div className="mb-4 flex items-center justify-between">
                            <span className="landing-icon"><Icon size={20} aria-hidden="true" /></span>
                            <ArrowUpRight size={16} className="text-muted-foreground" aria-hidden="true" />
                          </div>
                          <h3 className="text-base font-semibold">{service.name}</h3>
                          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{service.purpose}</p>
                          {service.availability === 'INFRASTRUCTURE_DEPENDENT' && (
                            <p className="mt-3 text-xs font-semibold text-[var(--primary)]">{service.availabilityLabel}</p>
                          )}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))}
          </div>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
