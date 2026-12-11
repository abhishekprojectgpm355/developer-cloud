# Commercial Website

The public commercial website is implemented inside `apps/web/src/app` reusing the existing Next.js 15 App Router, design tokens, `PublicHeader`, and `PublicFooter`.

## Routes
- `/`: Commercial homepage with student-first positioning, cloud services overview, workflow, SDK/CLI examples, FREE plan summary, sanitized StudentHub reference architecture, and FAQ.
- `/services` & `/services/[slug]`: Catalog of all 13 supported cloud services and reusable detail pages.
- `/templates`: Customer-facing architecture template gallery.
- `/pricing`: Authoritative FREE plan limits (`INR 0 / month`); paid plans remain unpublished drafts (`Coming Soon`).
- `/docs`: Developer documentation, service quickstarts, SDK/CLI reference, and error codes.
- `/status`: Customer-safe operational status page foundation.
- `/support`: Help Center, workspace-scoped support tickets, and abuse reporting.
- `/legal`: 8 unapproved draft policy foundations.
- `/robots.ts` & `/sitemap.ts`: Non-indexable in non-production environments; excludes `/dashboard/` and `/admin/`.
