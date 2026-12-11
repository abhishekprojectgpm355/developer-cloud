import { createRuntimeAgentServer } from './server.js';
import { writeTraefikRoutesBundle } from './docker-cli.js';

const port = Number(process.env.RUNTIME_AGENT_PORT || '4010');
const token = process.env.RUNTIME_AGENT_TOKEN?.trim() || '';

if (!token || token.length < 32) {
  console.error('[runtime-agent] RUNTIME_AGENT_TOKEN (>= 32 chars) is required');
  process.exit(1);
}

const server = createRuntimeAgentServer(token);

server.listen(port, '127.0.0.1', () => {
  console.log(`[runtime-agent] listening on http://127.0.0.1:${port}`);
  void writeTraefikRoutesBundle().catch((err) =>
    console.error('[runtime-agent] initial Traefik bundle sync failed:', err),
  );
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    server.close(() => process.exit(0));
  });
}
