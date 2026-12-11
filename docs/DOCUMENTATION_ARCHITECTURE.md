# Documentation Architecture

Documentation lives directly inside the Next.js application (`apps/web/src/app/docs/page.tsx`) and repository `docs/*.md`, avoiding a separate documentation server on the resource-constrained host.
- Copyable `CodeBlock` snippets are verified against `@cloud/sdk` and `@cloud/cli`.
- Internal administrative endpoints, host paths, and infrastructure credentials are excluded from customer documentation.
