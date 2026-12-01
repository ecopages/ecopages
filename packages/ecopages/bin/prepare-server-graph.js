import { runServerGraphPreparation } from '@ecopages/core/server-graph';

/**
 * Emits the production server graph from the config the CLI chose and records where it went, then exits.
 *
 * @remarks
 * `ecopages build` and `ecopages preview` run this in its own process before the build that renders from the graph:
 * the source core loaded here must never share an isolate with the graph's bundled core, and the entry is not run,
 * so `app.ts` is evaluated once per build.
 */
await runServerGraphPreparation();
process.exit(0);
