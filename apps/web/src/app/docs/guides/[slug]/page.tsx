import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, ArrowUpRight } from 'lucide-react';
import { guideSections, ServiceGuideContent } from '@/components/public/service-guide-content';
import { serviceGuides } from '@/lib/service-guides';

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return serviceGuides.map(({ id }) => ({ slug: id }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const guide = serviceGuides.find(({ id }) => id === slug);
  return guide ? { title: `${guide.title} | Developer Cloud Docs`, description: guide.description } : {};
}

export default async function ServiceGuidePage({ params }: Props) {
  const { slug } = await params;
  const guide = serviceGuides.find(({ id }) => id === slug);
  if (!guide) notFound();

  return (
    <div className="grid min-w-0 gap-8 xl:grid-cols-[minmax(0,1fr)_10rem] xl:gap-10">
      <article className="min-w-0">
        <header className="mb-8 space-y-4 border-b border-border pb-7">
          <Link className="product-inline-link" href="/docs#quickstarts"><ArrowLeft size={15} aria-hidden="true" /> Service quickstarts</Link>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{guide.title}</h1>
          <p className="max-w-2xl text-base leading-relaxed text-muted-foreground">{guide.description}</p>
          <Link className="product-action" href={guide.href}>Open in console <ArrowUpRight size={15} aria-hidden="true" /></Link>
        </header>
        <ServiceGuideContent guide={guide} deepLinks />
      </article>
      <nav aria-label="On this page" className="row-start-1 hidden self-start border-l border-border pl-4 text-sm xl:sticky xl:top-24 xl:col-start-2 xl:block">
        <p className="mb-3 font-semibold">On this page</p>
        <ul className="space-y-2">
          {guideSections.map(([id, label]) => (
            <li key={id}><a className="text-muted-foreground hover:text-[var(--primary)]" href={`#${id}`}>{label}</a></li>
          ))}
        </ul>
      </nav>
    </div>
  );
}
