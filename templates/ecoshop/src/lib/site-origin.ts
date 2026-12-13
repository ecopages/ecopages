/**
 * The site's public origin: `eco.config.ts` (`baseUrl`, which also names the host the production server answers),
 * canonical links, JSON-LD, `/llms.txt` and MCP results all read it. Request handling reads `request.url` instead.
 *
 * @remarks
 * Resolves `ECOPAGES_BASE_URL` (also set by `--base-url`) and falls back to the dev server origin, mirroring
 * Core's own `baseUrl` default.
 */
export const siteOrigin = (process.env.ECOPAGES_BASE_URL ?? 'http://localhost:3000').replace(/\/+$/u, '');
