import type { EcoBuildPlugin } from '../build/contracts/build-types.ts';
import type { AppRuntime } from './assembly/app-runtime.ts';
import type { AnyIntegrationPlugin } from '../plugins/integration-plugin.ts';
import type { Processor } from '../plugins/processor.ts';
import type { StylesheetKindsData } from '../plugins/stylesheet-kinds.ts';
import type { AllowedHosts, EcoPagesUserConfig, ResponseHeaderRule, TrustProxy } from './user-config-types.ts';
import type {
	CacheConfig,
	ComponentRenderInput,
	EcoComponent,
	PageMetadataProps,
	SitemapConfig,
} from '../types/contracts.ts';

/** Internal render input carrying route-resolved dependency roots. */
export type InternalComponentRenderInput = ComponentRenderInput & {
	foreignChildRoots?: ReadonlyArray<EcoComponent | Partial<EcoComponent>>;
	/**
	 * The declared components `component` renders, for one an Integration composed at render time. Their ownership
	 * graphs say whether it has Foreign Children, since it is in none itself.
	 */
	composes?: readonly EcoComponent[];
};

export interface RobotsPreference {
	/**
	 * The user agent
	 * If an empty array is provided, it will enable all paths for the user agent
	 * If a path is provided, it will disallow the path for the user agent
	 */
	[key: string]: string[];
}

/**
 * Represents the complete configuration object for EcoPages.
 */
export type EcoPagesAppConfig = {
	/**
	 * The base URL of the website, localhost or the domain
	 */
	baseUrl: string;
	/**
	 * Whether `baseUrl` is core's fallback because neither the config nor `ECOPAGES_BASE_URL` set it.
	 *
	 * @remarks
	 * `ecopages dev` then sets `baseUrl` to the origin it listens on, after any port fallback, so absolute URLs the
	 * app builds in development point at the running server. A build and a start keep the fallback.
	 */
	baseUrlFromDefault: boolean;
	/**
	 * The Base Path the site is served under, normalized to `''` or `/seg[/seg]` with no trailing slash.
	 */
	basePath: string;
	/**
	 * The root directory of the project
	 * @default "."
	 */
	rootDir: string;
	/**
	 * The root directory of the project
	 * @default "src"
	 */
	srcDir: string;
	/**
	 * The directory where the public files are located
	 * @default "public"
	 */
	publicDir: string;
	/**
	 * The directory where the pages are located
	 * @default "pages"
	 */
	pagesDir: string;
	/**
	 * The directory where the includes templates are located
	 * @default "includes"
	 */
	includesDir: string;
	/**
	 * The directory where the output will be located
	 * @default "dist"
	 */
	distDir: string;
	/**
	 * The directory where internal runtime and build artifacts are stored.
	 *
	 * @remarks
	 * This directory is not intended for deployment. It owns transpiled server
	 * modules, runtime manifests, and processor caches so `distDir` can remain a
	 * clean export tree.
	 *
	 * @default ".eco"
	 */
	workDir: string;
	/**
	 * The templates extensions based on the integrations
	 */
	templatesExt: string[];
	/**
	 * The robots.txt configuration, or `undefined` when the app sets none.
	 *
	 * @remarks
	 * The build writes a default `robots.txt` when this is `undefined`, unless a `public/` file, a Page, a Generated File or
	 * an `app.static()` route writes `robots.txt`; a configured one and any of those fail the build.
	 */
	robotsTxt?: {
		/**
		 * The robots preferences. The key is the user agent and the value is the disallowed paths.
		 * @default { "*": [] }
		 */
		preferences: RobotsPreference;
	};
	/**
	 * Automatic sitemap.xml generation during static export.
	 *
	 * @default { enabled: false, fileName: 'sitemap.xml', extraUrls: [], exclude: [] }
	 */
	sitemap: SitemapConfig;
	/**
	 * The Site Path of the sitemap the build writes, such as `/sitemap.xml`, or `null` when it writes none.
	 *
	 * @remarks
	 * A production start has no `sitemap` config, which is build-only, so `eco.serve.mjs` records this value and a
	 * Page rendered at request time, such as a not-found page, can still link the sitemap.
	 */
	sitemapPath: string | null;
	/** Additional paths to watch. Use this to monitor extra files. It is relative to the rootDir */
	additionalWatchPaths: string[];
	/**
	 * Globs, relative to `rootDir`, of files copied into `dist/server/` at build
	 * so production modules can read them next to `import.meta`.
	 */
	serverFiles?: string[];
	/**
	 * Static paths to SSR-prewarm in the background during development.
	 *
	 * @remarks
	 * Starts as the user's `devPrewarmPaths`. A Processor appends the paths it owns from `setup()`, which runs
	 * before the server reports that it is listening; core reads the list once, after that.
	 */
	devPrewarmPaths?: string[];
	/** Response headers from the user's `headers` option, validated at finalization. */
	headers?: ResponseHeaderRule[];
	/** The user's `maxRequestBodySize` in bytes, validated at finalization, or the default. */
	maxRequestBodySize: number;
	/** The user's `maxWebSocketMessageSize` in bytes, validated at finalization, or the default. */
	maxWebSocketMessageSize: number;
	trustProxy?: TrustProxy;
	/** The user's `allowedHosts`, validated at finalization. */
	allowedHosts?: AllowedHosts;
	csrf?: EcoPagesUserConfig['csrf'];
	/**
	 * @default { title: 'Ecopages', description: 'Ecopages' }
	 */
	defaultMetadata: PageMetadataProps;
	/** Integrations plugins */
	integrations: AnyIntegrationPlugin[];
	/** Derived Paths */
	absolutePaths: {
		config: string;
		/**
		 * The config module and the project files it imports. Only the config module when the config is
		 * in memory, is the emitted production config, or could not be scanned.
		 *
		 * @remarks
		 * Build-input fingerprints hash these files, so an edit to a plugin options module the
		 * config imports invalidates caches like an edit to the config itself. Development
		 * restarts on the same set.
		 */
		configModuleFiles: string[];
		/**
		 * The module the config was loaded from, when that is a build of `config`, such as the config graph of
		 * `ecopages build` and `ecopages dev`. A Worker that loads the config imports this file.
		 */
		configModule?: string;
		/** Public output directory served by the runtime (`<distDir>/client`). */
		distDir: string;
		workDir: string;
		includesDir: string;
		pagesDir: string;
		projectDir: string;
		publicDir: string;
		srcDir: string;
		htmlTemplatePath: string;
		errorPageTemplatePaths?: Record<400 | 401 | 403 | 404 | 409 | 500, string>;
		error404TemplatePath: string;
		error500TemplatePath: string;
	};
	/**
	 * The processors to be used in the app
	 */
	processors: Map<string, Processor>;
	/**
	 * The stylesheet kinds the build recorded in `eco.serve.mjs`.
	 *
	 * @remarks
	 * Set only on the config of a production start, which registers no Processor; elsewhere the kinds come from
	 * `processors` (`getStylesheetKinds`).
	 */
	recordedStylesheetKinds?: StylesheetKindsData;
	/**
	 * The semantic error statuses whose `public/<status>.html` the build kept, as recorded in `eco.serve.mjs`.
	 *
	 * @remarks
	 * Set only on the config of a production start, which has no `public/` to read: it serves the copy in `dist/client/`
	 * for these statuses in place of the built-in error page.
	 */
	recordedPublicErrorPages?: readonly number[];
	/**
	 * The `baseUrl` the build recorded in `eco.serve.mjs`, which wrote the build files that embed it.
	 *
	 * @remarks
	 * Set only on the config of a production start, where `ECOPAGES_BASE_URL` can make `baseUrl` another origin; the
	 * start then serves those files rendered again for `baseUrl` (`renderRuntimeBaseUrlFiles`).
	 */
	recordedBaseUrl?: string;
	/**
	 * Loaders to be used in the app, these are used to process the files when importing them
	 */
	loaders: Map<string, EcoBuildPlugin>;
	/**
	 * Cache configuration for ISR and page caching.
	 * @default { defaultStrategy: 'static', enabled: true }
	 */
	cache?: CacheConfig;
	/**
	 * The one runtime assembled by config finalization.
	 *
	 * @remarks
	 * Absent on a config that skipped finalization. Read it with `requireAppRuntime`, which throws
	 * rather than inventing a build adapter, manifest, or graph.
	 */
	appRuntime?: AppRuntime;
	/** How `ecopages build` packages the server, with the defaults applied. */
	build: { standalone: false | { include: readonly string[] }; output: 'auto' | 'static' };
	/**
	 * Development-only in-browser toolbar configuration.
	 */
	devToolbar?: {
		/**
		 * Whether the dev toolbar is enabled during watch mode.
		 *
		 * @default true when `package` is configured
		 */
		enabled?: boolean;
		/**
		 * Client package resolved from the application project and served from the development vendor graph.
		 *
		 * @example '@ecopages/dev-toolbar'
		 */
		package?: string;
	};
};

// Re-export HMR types from public-types for internal use
export type {
	ClientBridgeEvent,
	DefaultHmrContext,
	HmrFileChangeOptions,
	IHmrManager,
	IClientBridge,
} from '../types/contracts.ts';
