import type { InlineStylesheetsMode } from '../types/asset-types.ts';
import type { EcoBuildPlugin } from '../build/contracts/build-types.ts';
import type { AnyIntegrationPlugin } from '../plugins/integration-plugin.ts';
import type { AnyProcessor } from '../plugins/processor.ts';
import type { CacheConfig } from '../page-cache/cache.types.ts';
import type { EcoPagesAppConfig, RobotsPreference } from '../config/internal-types.ts';
import type { PageMetadataProps, SitemapConfig } from '../types/contracts.ts';
import type { GlobalScriptResolution } from './assembly/app-runtime.ts';

/**
 * Extra response headers for the requests a `source` pattern matches.
 *
 * @remarks
 * `source` is a URL pathname pattern that starts with `/`: `*` matches any characters except `/`, `**` matches
 * any characters including `/`, and everything else is literal. `/**` matches every path, `/assets/*` the files
 * directly in `/assets/`, and `/**\/*.wasm` every `.wasm` file.
 */
export type ResponseHeaderRule = {
	source: string;
	headers: Record<string, string>;
};

/**
 * Which forwarded headers a request URL may read: `true` for both `X-Forwarded-Host` and `X-Forwarded-Proto`, or the
 * ones named. A proxy that sets the protocol but passes the client's `X-Forwarded-Host` through is trusted with
 * `{ proto: true }`.
 */
export type TrustProxy = boolean | { host?: boolean; proto?: boolean };

/**
 * The hostnames the server answers: a list of hostnames and `*.example.com` wildcards, or `true` for every host.
 */
export type AllowedHosts = readonly string[] | true;

/**
 * Author-owned Ecopages configuration declared in `eco.config.ts`.
 *
 * @remarks
 * Author this object using `defineConfig({ ... })` in `eco.config.ts`.
 * This type excludes resolved absolute paths, derived integration extensions, and runtime
 * services attached when `createApp()` finalizes the config.
 *
 * @example
 * ```typescript
 * import { defineConfig } from '@ecopages/core/config';
 * import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
 *
 * export default defineConfig({
 *   integrations: [ecopagesJsxPlugin()],
 * });
 * ```
 */
export type EcoPagesUserConfig = {
	/**
	 * Absolute or relative path to the project root directory.
	 *
	 * @default process.cwd()
	 */
	rootDir?: string;

	/**
	 * Canonical base URL for production deployment (e.g. `https://example.com`).
	 *
	 * @remarks
	 * `ECOPAGES_BASE_URL` sets it when it is unset. A production start (`ecopages start`, `node dist/server/app.mjs`)
	 * takes `ECOPAGES_BASE_URL` over this value, so one build can serve another origin. Pages render with that origin,
	 * and `sitemap.xml` and Generated Files such as `llms.txt` are rendered again for it once, when the server starts;
	 * the files in `dist/` keep the build's `baseUrl`. When it names another host, the config's own host drops out of the allowed hosts: list it in
	 * `allowedHosts` to keep answering it.
	 *
	 * It must be an origin, with no path: a site served under a path, such as `https://user.github.io/repo/`, sets the
	 * path in `basePath`.
	 *
	 * @default 'http://localhost:3000'
	 */
	baseUrl?: string;

	/**
	 * The path the site is served under, such as `/repo` for `https://user.github.io/repo/`.
	 *
	 * @remarks
	 * Core prefixes every URL it emits (asset, script and stylesheet URLs, sitemap and robots entries) and serves the app
	 * under it in dev, start and preview: `/repo` redirects to `/repo/`, and a path outside it answers a plain 404. The
	 * static export in `dist/client` stays unprefixed, for a host that maps the path to it. Links an app writes go
	 * through `withBasePath()`. The build records it and no environment variable overrides it. `''` and `'/'` mean the
	 * origin root; segments may hold letters, digits, `.`, `_`, `~` and `-`, and the first may not be `assets` or `_hmr`,
	 * where the dev server answers its own endpoints.
	 *
	 * @default ''
	 */
	basePath?: string;

	/**
	 * Directory containing application source code, relative to `rootDir`.
	 *
	 * @default 'src'
	 */
	srcDir?: string;

	/**
	 * Directory for static public assets copied into `<distDir>/client`, relative to `srcDir`.
	 *
	 * @default 'public'
	 */
	publicDir?: string;

	/**
	 * Directory containing page route files and semantic HTML error pages (`400.ts` through `500.ts`), relative to `srcDir`.
	 *
	 * @default 'pages'
	 */
	pagesDir?: string;

	/**
	 * Directory containing reusable includes or the semantic `html.*` document shell, relative to `srcDir`.
	 *
	 * @default 'includes'
	 */
	includesDir?: string;

	/**
	 * Output root for the production build, relative to `rootDir`. Public files are written to `client/` and private server output to `server/` beneath it.
	 *
	 * @default 'dist'
	 */
	distDir?: string;

	/**
	 * Internal scratch and cache directory for build artifacts and virtual modules, relative to `rootDir`.
	 *
	 * @default '.eco'
	 */
	workDir?: string;

	/**
	 * Configuration for automatic `robots.txt` generation.
	 *
	 * @remarks
	 * Without it the build writes a `robots.txt` that allows every crawler, unless a `public/` file, a `robots.txt` Page
	 * or Generated File, or an `app.static('/robots.txt')` route writes the file, which replaces it. Setting it and writing the file
	 * yourself fails the build.
	 */
	robotsTxt?: {
		preferences: RobotsPreference;
	};

	/**
	 * Configuration for automatic `sitemap.xml` generation.
	 */
	sitemap?: SitemapConfig;

	/**
	 * Additional file or directory paths to watch during development.
	 */
	additionalWatchPaths?: string[];

	/**
	 * Globs, relative to `rootDir`, of files copied into `dist/server/` by
	 * basename so production code can read them next to `import.meta`. Two
	 * matches that share a basename fail the build. Prefer `public/` for static
	 * files the browser should fetch.
	 */
	serverFiles?: string[];

	/**
	 * URL route paths to prewarm in the background when the development server starts.
	 */
	devPrewarmPaths?: string[];

	/**
	 * The most bytes of request body a route's `schema.body` reads before it answers HTTP 413.
	 *
	 * @remarks
	 * The limit is checked against `Content-Length` first and counted while the body streams, so an oversized body
	 * is refused without buffering more than the limit. It covers JSON, text, urlencoded and multipart bodies read for a
	 * `schema.body`; a handler that reads `request` itself is not limited. Use `Infinity` for no limit.
	 *
	 * @default 10485760 (10 MiB)
	 */
	maxRequestBodySize?: number;

	/**
	 * Whether the request URL takes its host and protocol from `X-Forwarded-Host` and `X-Forwarded-Proto`: `true`
	 * for both, or `{ host?: boolean; proto?: boolean }` for one of them.
	 *
	 * @remarks
	 * By default the origin of `request.url` on the Ecopages server (Node or Bun) is the `Host` header the visitor sent; a request whose
	 * `Host` is missing or not a host is refused with HTTP 400 (see `allowedHosts`). Set this to `true` only when every request comes
	 * through a proxy you control that overwrites each forwarded header you trust: any other client can send them, and
	 * an app that builds absolute links or compares origins would then trust a value the visitor chose. Trust only
	 * `proto` when the proxy sets the protocol but passes `X-Forwarded-Host` through.
	 *
	 * @default false
	 */
	trustProxy?: TrustProxy;

	/**
	 * The hostnames the Ecopages server answers: hostnames and `*.example.com` wildcards, or `true` for every host.
	 * A request whose host is not allowed gets HTTP 400 before routing, and a WebSocket upgrade is refused the same way.
	 *
	 * @remarks
	 * The host checked is the one `request.url` carries: the `Host` header, or `X-Forwarded-Host` when
	 * `trustProxy` trusts it. It defends against DNS rebinding, where an attacker's domain resolves to your server and
	 * the browser sends the attacker's name as `Host` and `Origin`. Once a host is allowed, `request.url` is the address the visitor
	 * used, so the request origin check and any handler comparing `Origin` with it are sound.
	 *
	 * The list is the host of `baseUrl` (`ECOPAGES_BASE_URL` when `baseUrl` is unset, or at a production start) plus `allowedHosts`, which adds
	 * to it and never replaces it; add `localhost` when a health check calls the server by that name. `ecopages dev`
	 * and `ecopages preview` also allow `localhost`, its subdomains and IP addresses; `ecopages start` allows only the
	 * list. Ports are not compared. `*.example.com` matches a subdomain
	 * of any depth, not `example.com`. A value that is not `true` or a list of hostnames fails the config load.
	 *
	 * `true` turns the host check off, so a rebinding attacker can reach the server by name; a request that names no
	 * usable `Host` is still refused. Use it only when a proxy in front of the server already refuses unknown
	 * hosts. `app.fetch()` is not checked: it takes the URL it is given.
	 *
	 * A WebSocket upgrade whose `Origin` is not the origin of the request, such as one from a page of another site,
	 * is refused with HTTP 403; an upgrade without `Origin` passes.
	 *
	 * @default the host of `baseUrl`, plus `localhost` and IP addresses in development
	 */
	allowedHosts?: AllowedHosts;
	/**
	 * Origin checks for unsafe HTTP requests. Setting this to `false` is unsafe for routes that use
	 * browser credentials. Trusted origins are exact, serialized HTTP(S) origins.
	 */
	csrf?: false | { trustedOrigins?: readonly string[] };

	/**
	 * Headers added to every response the server sends: rendered pages, explicit routes and endpoints, and files
	 * from `public/` and `dist/client`, under `ecopages dev`, `start` and `preview`.
	 *
	 * @remarks
	 * Rules apply in order. A header here replaces one of the same name set by the framework or a handler.
	 * A static export carries no headers; configure them on the host.
	 *
	 * @example
	 * ```ts
	 * headers: [
	 *   { source: '/**', headers: { 'Cross-Origin-Opener-Policy': 'same-origin', 'Cross-Origin-Embedder-Policy': 'require-corp' } },
	 * ]
	 * ```
	 */
	headers?: ResponseHeaderRule[];

	/**
	 * Default fallback HTML `<head>` metadata (title, description, OpenGraph tags) applied across all pages.
	 */
	defaultMetadata?: PageMetadataProps;

	/**
	 * Integration plugins enabling template rendering (e.g. JSX, MDX, Lit, React).
	 */
	integrations?: AnyIntegrationPlugin[];

	/**
	 * PostCSS, Tailwind, or custom asset processors applied to imported styles and assets.
	 */
	processors?: AnyProcessor[];

	/**
	 * Build plugins, in the `EcoBuildPlugin` contract, that load or transform modules in every build.
	 */
	loaders?: EcoBuildPlugin[];

	/**
	 * Cache policy configuration for page and asset build outputs.
	 */
	cache?: CacheConfig;

	/**
	 * Development toolbar configuration and toggle options.
	 */
	devToolbar?: EcoPagesAppConfig['devToolbar'];

	/** How `ecopages build` packages the server. */
	build?: {
		/**
		 * Whether a build that writes `<distDir>/server/` copies every package the server imports into
		 * `<distDir>/server/node_modules/`, so `<distDir>` alone runs with `node` or `bun`, with no install beside it.
		 * `false` keeps the server importing packages from the `node_modules` the app installs, which must then be
		 * deployed with `<distDir>`. `include` names packages to copy, with their dependencies, that no import names
		 * literally, such as one another package loads by a computed name.
		 *
		 * @default {}
		 */
		standalone?: false | { include?: readonly string[] };
		/**
		 * What the build may produce. `'auto'` writes `<distDir>/server/` only when a route needs a server: an
		 * endpoint, an app handler or group, a WebSocket, a Page or `app.static()` view that is dynamic, revalidating
		 * or uses middleware, or what an Integration declares, such as a server function. `'static'` declares that
		 * none does, and fails the build naming each one that does, so a site meant for a static host can never need a
		 * server unnoticed. Generated Files never need one.
		 *
		 * @default 'auto'
		 */
		output?: 'auto' | 'static';
		/**
		 * Which stylesheets a production build writes in a `<style>` element instead of linking. `'auto'` inlines one
		 * under 4096 bytes, `'always'` every one, and `'never'` none. An inlined stylesheet saves a request on a cold
		 * load; a linked one is cached across pages. Development always links. Set `'never'` when a Content Security
		 * Policy without a nonce forbids inline styles.
		 *
		 * @default 'auto'
		 */
		inlineStylesheets?: InlineStylesheetsMode;
	};
};

/** Produces fresh plugin instances when one config module creates multiple apps in a process. */
export type EcoPagesUserConfigFactory = () => EcoPagesUserConfig;

export type LoadedEcoPagesUserConfig = {
	config: EcoPagesUserConfig;
	configFilePath: string;
};

export type FinalizeEcoPagesConfigOptions = {
	/**
	 * Path of the config module, stored as `absolutePaths.config`.
	 *
	 * @default `<rootDir>/eco.config.ts`
	 */
	configFilePath?: string;
	/**
	 * Working directory used when `rootDir` is omitted.
	 *
	 * @default process.cwd()
	 */
	cwd?: string;
	/**
	 * When the runtime's activations resolve Integration global scripts.
	 *
	 * @remarks
	 * The default follows the process command, `'browser-build'` for a production export. A process that runs a
	 * production export without that command, such as a test or the Lit static-render worker, passes
	 * `'browser-build'`.
	 *
	 * @defaultValue `'browser-build'` for a production export command, otherwise `'activation'`.
	 */
	globalScriptResolution?: GlobalScriptResolution;
	/**
	 * The source of a config module that `configFilePath` names a build of, such as the config graph the CLI loads.
	 *
	 * @remarks
	 * `absolutePaths.config` then names `configFile`, the file a watcher sees edited, and
	 * `absolutePaths.configModuleFiles` the project files of `moduleFiles`, the closure the build of it read;
	 * `configFilePath` becomes `absolutePaths.configModule`, the file a Worker can load.
	 */
	source?: ConfigModuleSource;
};

/** The source config a config module was built from, and the files that build read. */
export type ConfigModuleSource = {
	/** Absolute path of the source config. */
	configFile: string;
	/** Absolute paths of the modules the build of `configFile` read, packages included; only project files are kept. */
	moduleFiles: readonly string[];
};

export type LoadEcoPagesConfigOptions = {
	configFile?: string;
	cwd?: string;
	/** See {@link FinalizeEcoPagesConfigOptions.globalScriptResolution}. */
	globalScriptResolution?: GlobalScriptResolution;
	/**
	 * Output and work directories that replace the config's `distDir` and `workDir`.
	 *
	 * @remarks
	 * A worker that renders for a build in progress, such as the Lit static-render worker, passes the directories
	 * of that build, which may differ from the configured ones.
	 */
	directories?: { distDir: string; workDir: string };
	/** See {@link FinalizeEcoPagesConfigOptions.source}. */
	source?: ConfigModuleSource;
};
