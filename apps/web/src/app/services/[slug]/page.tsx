import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowRight, BookOpen, Check } from 'lucide-react';
import { PublicFooter } from '@/components/public/public-footer';
import { PublicHeader } from '@/components/public/public-header';
import { getServiceIcon } from '@/components/public/service-icons';
import { CLOUD_SERVICES_CATALOG, getServiceBySlug } from '@/lib/services-catalog';

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return CLOUD_SERVICES_CATALOG.map(({ slug }) => ({ slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const service = getServiceBySlug((await params).slug);
  return service ? { title: `${service.name} | Developer Cloud`, description: service.purpose } : {};
}

export default async function ServiceDetailPage({ params }: Props) {
  const service = getServiceBySlug((await params).slug);
  if (!service) notFound();
  const Icon = getServiceIcon(service.slug);

  return (
    <div className="flex min-h-screen flex-col">
      <PublicHeader />
      <main className="flex-1">
        <section className="landing-hero">
          <div className="product-wrap py-12 sm:py-16">
            <Link href="/services" className="inline-flex items-center gap-2 text-sm text-[#b4c6cb] hover:text-white">
              <ArrowLeft size={16} aria-hidden="true" /> All services
            </Link>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <span className="grid size-12 place-items-center rounded-xl bg-white/10 text-[#a2edda]">
                <Icon size={23} aria-hidden="true" />
              </span>
              <p className="landing-eyebrow text-[#a2edda]">{service.category}</p>
            </div>
            <h1 className="landing-title mt-4 max-w-4xl">{service.name}</h1>
            <p className="mt-5 max-w-2xl text-base leading-relaxed text-[#b4c6cb] sm:text-lg">{service.purpose}</p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link href={service.createHref} className="landing-hero-action landing-hero-action-primary">
                Open console <ArrowRight size={16} aria-hidden="true" />
              </Link>
              <Link href={service.docAnchor} className="landing-hero-action">
                <BookOpen size={16} aria-hidden="true" /> Quickstart
              </Link>
            </div>
          </div>
        </section>
        <div className="product-wrap grid items-start gap-5 py-12 md:grid-cols-[1.35fr_1fr] sm:py-16">
          <section className="landing-card">
            <h2 className="text-xl font-semibold tracking-tight">Features</h2>
            <ul className="mt-4 divide-y divide-border">
              {service.features.map((feature) => (
                <li key={feature} className="flex items-start gap-3 py-3 text-sm leading-relaxed">
                  <Check size={17} className="mt-0.5 shrink-0 text-[var(--primary)]" aria-hidden="true" />
                  {feature}
                </li>
              ))}
            </ul>
          </section>
          <section className="landing-card">
            <h2 className="text-xl font-semibold tracking-tight">Availability and limits</h2>
            <p className="mt-4 text-sm font-semibold text-[var(--primary)]">{service.availabilityLabel}</p>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{service.limitsNote}</p>
          </section>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
