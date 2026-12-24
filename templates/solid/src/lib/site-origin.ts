/**
 * Canonical site origin of `eco.config.ts` (`baseUrl`).
 *
 * @remarks
 * Resolves `ECOPAGES_BASE_URL` (also set by `--base-url`) and falls back to the dev server origin, mirroring
 * Core's own `baseUrl` default. The document head spells canonical links from it with `toAbsoluteUrl()`.
 */
export const siteOrigin = (process.env.ECOPAGES_BASE_URL ?? 'http://localhost:3000').replace(/\/+$/u, '');
