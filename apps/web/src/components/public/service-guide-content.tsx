import Link from 'next/link';
import { CodeBlock } from '@/components/ui/code-block';
import { serviceGuides, type ServiceGuide } from '@/lib/service-guides';

export const guideSections = [
  ['prerequisites', 'Prerequisites'],
  ['setup', 'Set up'],
  ['verification', 'Verify'],
  ['troubleshooting', 'Troubleshooting'],
] as const;

export function ServiceGuideContent({ guide, deepLinks = false }: { guide: ServiceGuide; deepLinks?: boolean }) {
  return (
    <div className="space-y-7 text-sm leading-relaxed">
      {guideSections.map(([id, label]) => (
        <section id={deepLinks ? id : undefined} key={id} className="scroll-mt-24 space-y-3">
          {deepLinks ? <h2 className="text-xl font-semibold tracking-tight">{label}</h2> : <h3 className="text-base font-semibold">{label}</h3>}
          {id === 'prerequisites' && (
            <ul className="list-disc space-y-2 pl-5 text-muted-foreground">
              {guide.prerequisites.map((item) => <li key={item}>{item}</li>)}
            </ul>
          )}
          {id === 'setup' && (
            <ol className="list-decimal space-y-3 pl-5 text-muted-foreground">
              {guide.steps.map((step) => <li key={step}>{step}</li>)}
            </ol>
          )}
          {id === 'verification' && (
            <>
              <p className="text-muted-foreground">{guide.verification}</p>
              {guide.example && <CodeBlock {...guide.example} />}
            </>
          )}
          {id === 'troubleshooting' && (
            <dl className="divide-y divide-border rounded-lg border border-border">
              {guide.troubleshooting.map(({ symptom, resolution }) => (
                <div className="px-4 py-3" key={symptom}>
                  <dt className="font-semibold">{symptom}</dt>
                  <dd className="mt-1 text-muted-foreground">{resolution}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      ))}
      {deepLinks && guide.related?.length && (
        <section className="space-y-3 border-t border-border pt-5">
          <h2 className="text-lg font-semibold">Related guides</h2>
          <ul className="flex flex-wrap gap-2">
            {serviceGuides.filter(({ id }) => guide.related?.includes(id)).map(({ id, title }) => (
              <li key={id}><Link className="product-action" href={`/docs/guides/${id}`}>{title}</Link></li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
