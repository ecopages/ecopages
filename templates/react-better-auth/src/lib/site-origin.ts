/**
 * Canonical site origin of `eco.config.ts` (`baseUrl`).
 *
 * @remarks
 * Resolves `ECOPAGES_BASE_URL` (also set by `--base-url`) and falls back to the dev server origin, mirroring
 * Core's own `baseUrl` default. The document head spells canonical links from it with `toAbsoluteUrl()`.
 */
export const siteOrigin = (process.env.ECOPAGES_BASE_URL ?? 'http://localhost:3000').replace(/\/+$/u, '');

/**
 * The Base Path the site is served under: `''` at the origin root, else `/seg[/seg]` with no trailing slash, such as
 * `/sub`.
 *
 * @remarks
 * `eco.config.ts` passes it as `basePath`, and Better Auth needs it before the app is created, to mount its API at
 * `<basePath>/api/auth`, so both read it from this module. Pages and the browser read the Base Path with
 * `withBasePath()`.
 */
export const siteBasePath = '';
