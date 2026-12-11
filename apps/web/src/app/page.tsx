import Link from 'next/link';
import { ArrowRight, ArrowUpRight, BookOpen, Terminal } from 'lucide-react';
import { PublicFooter } from '@/components/public/public-footer';
import { PublicHeader } from '@/components/public/public-header';
import { LandingProfile } from '@/components/public/landing-profile';
import { PublicAccountProvider } from '@/components/public/public-account';
import { getServiceIcon } from '@/components/public/service-icons';

const featured = [
  { slug: 'applications', title: 'Applications', detail: 'Deploy web apps from trusted repositories or approved images.' },
  { slug: 'databases', title: 'PostgreSQL', detail: 'Provision databases with isolated credentials and automated backups.' },
  { slug: 'storage', title: 'Object Storage', detail: 'Store private files and share them with expiring links.' },
  { slug: 'authentication', title: 'Authentication', detail: 'Add OpenID Connect login and session handling to your apps.' },
];

const deploymentOptions = [
  { slug: 'static-hosting', title: 'Static sites', detail: 'Publish a ZIP bundle' },
  { slug: 'applications', title: 'Web applications', detail: 'Deploy a trusted repository or image' },
  { slug: 'workers', title: 'Background workers', detail: 'Run queues and scheduled jobs' },
];

export default function HomePage() {
  return (
    <PublicAccountProvider>
      <div className="flex min-h-screen flex-col">
        <PublicHeader />
        <main className="flex-1">
          <section className="landing-hero">
            <div className="product-wrap grid items-center gap-10 py-16 sm:py-24 lg:grid-cols-[1.2fr_0.8fr] lg:gap-16 lg:py-28">
              <div>
                <p className="landing-eyebrow text-[#a2edda]">Self-hosted cloud platform</p>
                <h1 className="landing-title mt-5 max-w-2xl">Deploy apps on your infrastructure.</h1>
                <p className="mt-6 max-w-lg text-base leading-relaxed text-[#b4c6cb] sm:text-lg">
                  Run web apps and manage PostgreSQL, object storage, and authentication from one console.
                </p>
                <div className="mt-8 flex flex-wrap gap-3">
                  <Link href="/dashboard" className="landing-hero-action landing-hero-action-primary">
                    Open console <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                  <Link href="/docs" className="landing-hero-action">
                    <BookOpen size={16} aria-hidden="true" /> Documentation
                  </Link>
                </div>
              </div>
              <section aria-labelledby="deployment-options" className="landing-launch">
                <div className="flex items-center gap-3 border-b border-white/15 px-5 py-4 sm:px-6">
                  <Terminal size={20} className="text-[#a2edda]" aria-hidden="true" />
                  <h2 id="deployment-options" className="text-sm font-semibold">Deployment options</h2>
                </div>
                <ul className="divide-y divide-white/10 px-5 sm:px-6">
                  {deploymentOptions.map(({ slug, title, detail }) => {
                    const Icon = getServiceIcon(slug);
                    return (
                      <li key={slug}>
                        <Link href={`/services/${slug}`} className="group flex items-center gap-3 py-4 sm:gap-4">
                          <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/10 text-[#a2edda]">
                            <Icon size={19} aria-hidden="true" />
                          </span>
                          <span className="min-w-0 flex-1">
                            <span className="block text-sm font-semibold group-hover:text-[#a2edda]">{title}</span>
                            <span className="block text-xs leading-relaxed text-[#b4c6cb]">{detail}</span>
                          </span>
                          <ArrowUpRight size={16} className="shrink-0 text-[#a2edda]" aria-hidden="true" />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </section>
            </div>
          </section>

          <LandingProfile />

          <section className="product-wrap py-14 sm:py-20">
            <div className="mb-7 flex flex-wrap items-baseline justify-between gap-4">
              <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Cloud services</h2>
              <Link href="/services" className="product-inline-link">
                Explore all services <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </div>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {featured.map(({ slug, title, detail }) => {
                const Icon = getServiceIcon(slug);
                return (
                  <li key={slug}>
                    <Link href={`/services/${slug}`} className="landing-card group block h-full">
                      <div className="mb-6 flex items-center justify-between gap-3">
                        <span className="landing-icon"><Icon size={21} aria-hidden="true" /></span>
                        <ArrowUpRight size={16} className="text-muted-foreground" aria-hidden="true" />
                      </div>
                      <h3 className="text-lg font-semibold tracking-tight">{title}</h3>
                      <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{detail}</p>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>

          <section className="product-wrap pb-14 sm:pb-20">
            <div className="landing-card flex flex-wrap items-center justify-between gap-5">
              <div>
                <h2 className="text-xl font-semibold tracking-tight">Start with a free workspace</h2>
                <p className="mt-1 text-sm text-muted-foreground">See the service quotas included in local preview.</p>
              </div>
              <Link href="/pricing" className="product-action">View pricing <ArrowRight size={16} aria-hidden="true" /></Link>
            </div>
          </section>
        </main>
        <PublicFooter />
      </div>
    </PublicAccountProvider>
  );
}
