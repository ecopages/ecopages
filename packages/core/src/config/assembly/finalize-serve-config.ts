import { assertTrustedOrigins } from '../../adapters/shared/http/request-origin.ts';
import { path } from '@ecopages/file-system/path';
import { getEcopagesEnv } from '../../environment.ts';
import { fileSystem } from '@ecopages/file-system';
import { createAppRuntime } from './app-runtime.ts';
import { appLogger } from '../../global/app-logger.ts';
import { HTML_PAGES_INTEGRATION_NAME } from '../../html-pages/html-page-module.ts';
import { IntegrationPlugin, type AnyIntegrationPlugin } from '../../plugins/integration-plugin.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { invariant } from '../../utils/invariant.ts';
import { normalizeBasePath, setProcessBasePath, setProcessBaseUrl } from '../../utils/base-path.ts';
import { FILE_ROLE_SUFFIXES, matchRoleSuffix } from '../../utils/file-roles.ts';
import {
	DEFAULT_ECOPAGES_DIST_DIR,
	DEFAULT_ECOPAGES_HOSTNAME,
	DEFAULT_ECOPAGES_PORT,
	DEFAULT_ECOPAGES_WORK_DIR,
	DEFAULT_MAX_REQUEST_BODY_SIZE,
} from '../../constants.ts';
import { assertAllowedHosts } from '../../adapters/shared/http/host-policy.ts';
import { assertResponseHeaderRules } from '../../adapters/shared/http/response-headers.ts';
import { DEFAULT_ECO_CONFIG_FILENAME, resolveUserConfigRootDir } from '../resolve-eco-config-path.ts';
import type { ConfigModuleSource, EcoPagesUserConfig, FinalizeEcoPagesConfigOptions } from '../user-config-types.ts';
import { readProductionServerTemplates, type RecordedTemplate } from '../../build/server/server-modules-manifest.ts';
import { CLIENT_OUTPUT_DIR } from '../../utils/resolve-entry-file.ts';
import { DEFAULT_PAGES_DIR } from '../../router/server/pages-dir.ts';
import { serverGraphBundleDir, type ServerGraph } from '../../deployment/server-graph.ts';
import { SERVE_CONFIG_FILENAME, type ServeConfig } from '../../deployment/serve-config.ts';
import type { GlobalScriptResolution } from './app-runtime.ts';
import { resolveSitemapFile, sitemapSitePath } from '../../utils/sitemap-file.ts';

const finalizedPluginInstances = new WeakSet<object>();

/** Options that named a folder the framework used to treat as a role. */
const REMOVED_DIRECTORY_OPTIONS = ['layoutsDir', 'componentsDir'] as const;

function assertCsrfConfig(csrf: EcoPagesUserConfig['csrf']): void {
	if (csrf === undefined || csrf === false) return;
	if (!csrf || typeof csrf !== 'object' || Array.isArray(csrf)) {
		throw new Error('The csrf option must be false or an object with trustedOrigins.');
	}
	assertTrustedOrigins('csrf.trustedOrigins', csrf.trustedOrigins);
}

/**
 * Rejects values that are not a `defineConfig(...)` object.
 *
 * @remarks
 * Plain JavaScript configs bypass the parameter type, and an already finalized config or
 * the earlier `{ config, configFilePath }` argument would otherwise be finalized with
 * silent defaults or fail far from the cause.
 */
function assertUserConfig(userConfig: EcoPagesUserConfig, configFilePath: string | undefined): void {
	if (userConfig.processors instanceof Map || 'absolutePaths' in userConfig) {
		const source = configFilePath ? ` from ${configFilePath}` : '';
		throw new Error(
			`Expected a defineConfig(...) object but received an already finalized app config${source}. Export defineConfig(...) from eco.config.ts and let createApp() finalize it.`,
		);
	}

	for (const option of REMOVED_DIRECTORY_OPTIONS) {
		if (option in userConfig) {
			const source = configFilePath ? ` in ${configFilePath}` : '';
			throw new Error(
				`The ${option} option${source} was removed. Layouts and components are found from the files that reference them, so no folder carries meaning. Delete ${option} from the config; src/layouts and src/components stay as conventions, and any folder works.`,
			);
		}
	}

	if (userConfig.build && typeof userConfig.build === 'object' && 'pageFormat' in userConfig.build) {
		const source = configFilePath ? ` in ${configFilePath}` : '';
		throw new Error(
			`The build.pageFormat option${source} was removed. Every Page is written as <page>/index.html and addressed as /<page>/. Delete build.pageFormat from the config.`,
		);
	}

	if ('configFilePath' in userConfig) {
		throw new Error(
			'finalizeEcoPagesConfig() takes the user config first: finalizeEcoPagesConfig(userConfig, { configFilePath }).',
		);
	}
}

/** An empty string keeps the default, as an omitted field does. */
function resolveDirectories(userConfig: EcoPagesUserConfig) {
	return {
		srcDir: userConfig.srcDir || 'src',
		pagesDir: userConfig.pagesDir || DEFAULT_PAGES_DIR,
		includesDir: userConfig.includesDir || 'includes',
		publicDir: userConfig.publicDir || 'public',
		distDir: userConfig.distDir || DEFAULT_ECOPAGES_DIST_DIR,
		workDir: userConfig.workDir || DEFAULT_ECOPAGES_WORK_DIR,
	};
}

/**
 * @remarks
 * The config sets `baseUrl` at build, where `ECOPAGES_BASE_URL` only fills it in. A start from a server graph serves
 * wherever it is deployed, so there the variable wins over the value the build recorded: one build can serve several
 * origins. The start serves the build files that embed the recorded value, the sitemap and Generated Files, rendered
 * again for the variable's origin (`renderRuntimeBaseUrlFiles`).
 */
function resolveBaseUrl(
	baseUrl: string | undefined,
	startsFromServerGraph: boolean,
): Pick<EcoPagesAppConfig, 'baseUrl' | 'baseUrlFromDefault'> {
	const fromEnv = getEcopagesEnv('ECOPAGES_BASE_URL');
	const resolved = startsFromServerGraph ? fromEnv || baseUrl : baseUrl || fromEnv;
	return resolved
		? { baseUrl: assertOriginBaseUrl(resolved), baseUrlFromDefault: false }
		: { baseUrl: `http://${DEFAULT_ECOPAGES_HOSTNAME}:${DEFAULT_ECOPAGES_PORT}`, baseUrlFromDefault: true };
}

/**
 * @remarks
 * Checks the effective value, after `ECOPAGES_BASE_URL`, so the variable cannot carry a path either. A path belongs in
 * `basePath`, which the build records and no variable overrides.
 *
 * @throws When `baseUrl` is not an `http(s)` origin: it has credentials, a path other than `/`, a query or a hash.
 */
function assertOriginBaseUrl(baseUrl: string): string {
	const url = URL.parse(baseUrl);
	if (!url || (url.protocol !== 'http:' && url.protocol !== 'https:')) {
		throw new Error(`baseUrl must be an http(s) origin, received ${JSON.stringify(baseUrl)}.`);
	}
	if (url.username !== '' || url.password !== '' || url.pathname !== '/' || url.search !== '' || url.hash !== '') {
		const suggestion =
			url.pathname === '/' ? '' : `; put ${JSON.stringify(url.pathname.replace(/\/$/u, ''))} in basePath`;
		throw new Error(`baseUrl must be an origin, received ${JSON.stringify(baseUrl)}${suggestion}.`);
	}
	return baseUrl;
}

function resolveSitemap(sitemap: EcoPagesUserConfig['sitemap']): EcoPagesAppConfig['sitemap'] {
	return {
		enabled: false,
		fileName: 'sitemap.xml',
		...sitemap,
		extraUrls: sitemap?.extraUrls ?? [],
		exclude: sitemap?.exclude ?? [],
	};
}

/** The Site Path of the file {@link resolveSitemap}'s config writes, or `null` when it is off. */
function resolveSitemapPath(sitemap: EcoPagesAppConfig['sitemap']): string | null {
	return sitemap.enabled ? sitemapSitePath(resolveSitemapFile(sitemap)) : null;
}

function findDuplicate(values: string[]): string | undefined {
	const seen = new Set<string>();
	for (const value of values) {
		if (seen.has(value)) return value;
		seen.add(value);
	}
	return undefined;
}

function collectTemplateExtensions(integrations: AnyIntegrationPlugin[]): string[] {
	const names = new Set(integrations.map((integration) => integration.name));
	const duplicateName = findDuplicate(integrations.map((integration) => integration.name));
	invariant(
		duplicateName === undefined,
		`Integration names must be unique: "${duplicateName}" is registered twice.${
			duplicateName === HTML_PAGES_INTEGRATION_NAME
				? ` Core registers "${HTML_PAGES_INTEGRATION_NAME}" for .html Pages unless an Integration owns .html; rename yours.`
				: ''
		}`,
	);

	if (names.has('kitajs') && names.has('react')) {
		appLogger.debug(
			'Both kitajs and react integrations are enabled. Use per-file JSX import source/pragma consistently (e.g. `/** @jsxImportSource react */` for React files and `/** @jsxImportSource @kitajs/html */` for Kita files).',
		);
	}

	for (const integration of integrations) {
		const reserved = integration.extensions.find((extension) => matchRoleSuffix(extension));
		invariant(
			reserved === undefined,
			`Integration "${integration.name}" registers "${reserved}", which is reserved for role files: ${FILE_ROLE_SUFFIXES.join(', ')}.`,
		);
	}

	const extensions = integrations.flatMap((integration) => integration.extensions);
	const duplicateExtension = findDuplicate(extensions);
	invariant(
		duplicateExtension === undefined,
		`Integration extensions must be unique: "${duplicateExtension}" is registered by more than one Integration.`,
	);
	return extensions;
}

function getPluginInstances(userConfig: EcoPagesUserConfig): object[] {
	const pluginInstances = new Set<object>();
	for (const plugin of [
		...(userConfig.integrations ?? []),
		...(userConfig.processors ?? []),
		...(userConfig.loaders ?? []),
	]) {
		if ((typeof plugin === 'object' && plugin !== null) || typeof plugin === 'function') {
			pluginInstances.add(plugin);
		}
	}
	return [...pluginInstances];
}

/**
 * Resolves `dirPath/basename` against the registered template extensions.
 *
 * @remarks
 * With `recorded`, the templates the build of a server graph emitted (`readProductionServerTemplates`), the template
 * is the one the build chose, and no file is read: a production start renders the templates the build rendered
 * whatever the source tree holds. Otherwise the one file that exists is the template. With neither, the first extension gives
 * a stable path where no file is.
 *
 * @throws When more than one extension matches, such as `html.tsx` next to `html.html`.
 */
function resolveSemanticTemplatePath(
	dirPath: string,
	basename: string,
	extensions: string[],
	rootDir: string,
	recorded: Readonly<Record<string, RecordedTemplate>> | undefined,
): string {
	const candidates = extensions.map((extension) => path.join(dirPath, `${basename}${extension}`));
	if (recorded) {
		const template = recorded[basename];
		return template === undefined ? candidates[0]! : path.resolve(rootDir, template.filePath);
	}
	const matches = candidates.filter((candidate) => fileSystem.exists(candidate));
	invariant(matches.length <= 1, `Multiple ${basename} templates found: ${matches.join(', ')}`);
	return matches[0] ?? candidates[0]!;
}

function createAbsolutePaths(
	config: Omit<EcoPagesAppConfig, 'absolutePaths'>,
	configFilePath: string,
	configModuleFiles: string[],
	source: ConfigModuleSource | undefined,
	serverGraphDir: string | undefined,
): EcoPagesAppConfig['absolutePaths'] {
	const srcDir = path.resolve(config.rootDir, config.srcDir);
	const includesDir = path.join(srcDir, config.includesDir);
	const pagesDir = path.join(srcDir, config.pagesDir);
	const recorded = serverGraphDir === undefined ? undefined : (readProductionServerTemplates(serverGraphDir) ?? {});
	const resolveTemplate = (dir: string, basename: string) =>
		resolveSemanticTemplatePath(dir, basename, config.templatesExt, config.rootDir, recorded);
	const errorPage = (status: number) => resolveTemplate(pagesDir, String(status));
	const errorPageTemplatePaths = {
		400: errorPage(400),
		401: errorPage(401),
		403: errorPage(403),
		404: errorPage(404),
		409: errorPage(409),
		500: errorPage(500),
	};

	return {
		config: source ? path.resolve(source.configFile) : configFilePath,
		configModuleFiles,
		...(source ? { configModule: configFilePath } : {}),
		projectDir: config.rootDir,
		srcDir,
		distDir: path.resolve(config.rootDir, config.distDir, CLIENT_OUTPUT_DIR),
		workDir: path.resolve(config.rootDir, config.workDir),
		includesDir,
		pagesDir,
		publicDir: path.join(srcDir, config.publicDir),
		htmlTemplatePath: resolveTemplate(includesDir, 'html'),
		errorPageTemplatePaths,
		error404TemplatePath: errorPageTemplatePaths[404],
		error500TemplatePath: errorPageTemplatePaths[500],
	};
}

/**
 * Fails the load of a `maxRequestBodySize` that is not a number of bytes above 0 (`Infinity` is allowed).
 */
function assertMaxRequestBodySize(size: unknown): void {
	if (size === undefined || (typeof size === 'number' && size > 0)) return;
	throw new Error(
		`Invalid "maxRequestBodySize" option ${String(size)}: use a number of bytes above 0, or Infinity for no limit.`,
	);
}

/** @throws When the config's header rules, body size limit, allowed hosts or CSRF options are malformed. */
function assertRequestOptions(userConfig: EcoPagesUserConfig): void {
	if (userConfig.headers !== undefined) assertResponseHeaderRules(userConfig.headers);
	assertMaxRequestBodySize(userConfig.maxRequestBodySize);
	assertAllowedHosts(userConfig.allowedHosts);
	assertCsrfConfig(userConfig.csrf);
}

/** @throws When `standalone` is neither `false` nor an object whose `include` lists package names. */
function resolveStandalone(
	standalone: NonNullable<EcoPagesUserConfig['build']>['standalone'],
): EcoPagesAppConfig['build']['standalone'] {
	if (standalone === false) return false;
	const include = standalone?.include ?? [];
	if (
		(standalone !== undefined && (typeof standalone !== 'object' || standalone === null)) ||
		!Array.isArray(include) ||
		include.some((name) => typeof name !== 'string' || name === '')
	) {
		throw new Error('build.standalone must be false or { include?: string[] } naming packages.');
	}
	return { include: [...include] };
}

/** @throws When `output` is neither `'auto'` nor `'static'`. */
function resolveBuildOutput(
	output: NonNullable<EcoPagesUserConfig['build']>['output'],
): EcoPagesAppConfig['build']['output'] {
	if (output === undefined) return 'auto';
	if (output !== 'auto' && output !== 'static') {
		throw new Error(`build.output must be 'auto' or 'static', got ${JSON.stringify(output)}.`);
	}
	return output;
}

/** @throws When `mode` is none of `'auto'`, `'always'` and `'never'`. */
function resolveInlineStylesheets(
	mode: NonNullable<EcoPagesUserConfig['build']>['inlineStylesheets'],
): EcoPagesAppConfig['build']['inlineStylesheets'] {
	if (mode === undefined) return 'auto';
	if (mode !== 'auto' && mode !== 'always' && mode !== 'never') {
		throw new Error(`build.inlineStylesheets must be 'auto', 'always' or 'never', got ${JSON.stringify(mode)}.`);
	}
	return mode;
}

/** The options of {@link resolveServeConfig}. */
type ResolveServeConfigOptions = FinalizeEcoPagesConfigOptions & {
	/**
	 * The emitted server graph a production start runs, whose serve projection `configFilePath` names.
	 *
	 * @remarks
	 * Only {@link finalizeServeConfig} passes it. The app then runs only what that graph's build emitted, so its Html and
	 * error-page templates are the ones the build recorded there, and finalization reads no source file to choose them.
	 * The graph's bundle owns the layout: the output directory is the folder that holds the graph, whatever links lead
	 * to it.
	 */
	serverGraph?: ServerGraph;
};

/**
 * @remarks
 * A config a server graph runs takes its layout from the graph's bundle: relative paths resolve against the build's
 * working directory in the graph's frame, and the output directory is the folder that holds the graph. Any other
 * config resolves against the given working directory.
 */
function resolveAppLayout(
	userConfig: EcoPagesUserConfig,
	options: ResolveServeConfigOptions,
): { rootDir: string; directories: ReturnType<typeof resolveDirectories>; configFilePath: string } {
	const { serverGraph } = options;
	const cwd = serverGraph?.cwd ?? options.cwd ?? path.cwd();
	const directories = resolveDirectories(userConfig);
	const rootDir = resolveUserConfigRootDir(userConfig.rootDir, cwd);
	const configFilePath = options.configFilePath
		? path.resolve(cwd, options.configFilePath)
		: path.join(rootDir, DEFAULT_ECO_CONFIG_FILENAME);
	if (serverGraph) directories.distDir = path.relative(rootDir, serverGraphBundleDir(serverGraph)) || '.';
	return { rootDir, directories, configFilePath };
}

/**
 * Validates the user config and resolves the serve data of the app config: `baseUrl`, the directories and absolute
 * paths, the request options, metadata, cache options and Integrations.
 *
 * @remarks
 * The result has no runtime, no Processors and no loaders, and its `configModuleFiles` lists only the config file:
 * reading the modules a config imports, and every Processor check, is build work ({@link finalizeEcoPagesConfig}).
 *
 * @throws When `userConfig` is an already finalized config; when Integration names or extensions repeat; when a
 * semantic template matches more than one extension; when a request option is malformed.
 */
export function resolveServeConfig(
	userConfig: EcoPagesUserConfig,
	options: ResolveServeConfigOptions = {},
): EcoPagesAppConfig {
	const { serverGraph } = options;
	const { rootDir, directories, configFilePath } = resolveAppLayout(userConfig, options);
	assertRequestOptions(userConfig);
	const integrations = userConfig.integrations ?? [];
	const sitemap = resolveSitemap(userConfig.sitemap);
	const partialConfig: Omit<EcoPagesAppConfig, 'absolutePaths'> = {
		...resolveBaseUrl(userConfig.baseUrl, serverGraph !== undefined),
		basePath: normalizeBasePath(userConfig.basePath ?? ''),
		rootDir,
		...directories,
		robotsTxt: userConfig.robotsTxt,
		sitemap,
		sitemapPath: resolveSitemapPath(sitemap),
		defaultMetadata: {
			title: 'Ecopages',
			description: 'This is a static site generated with Ecopages',
			...userConfig.defaultMetadata,
		},
		integrations,
		templatesExt: collectTemplateExtensions(integrations),
		processors: new Map(),
		loaders: new Map(),
		additionalWatchPaths: userConfig.additionalWatchPaths ?? [],
		devPrewarmPaths: userConfig.devPrewarmPaths ?? [],
		serverFiles: userConfig.serverFiles,
		headers: userConfig.headers,
		trustProxy: userConfig.trustProxy,
		allowedHosts: userConfig.allowedHosts,
		csrf: userConfig.csrf,
		maxRequestBodySize: userConfig.maxRequestBodySize ?? DEFAULT_MAX_REQUEST_BODY_SIZE,
		cache: userConfig.cache,
		devToolbar: userConfig.devToolbar,
		build: {
			standalone: resolveStandalone(userConfig.build?.standalone),
			output: resolveBuildOutput(userConfig.build?.output),
			inlineStylesheets: resolveInlineStylesheets(userConfig.build?.inlineStylesheets),
		},
	};
	return {
		...partialConfig,
		absolutePaths: createAbsolutePaths(
			partialConfig,
			configFilePath,
			[configFilePath],
			options.source,
			serverGraph?.dir,
		),
	};
}

/**
 * Runs `assemble` once the config's plugin instances are claimed for this app.
 *
 * @remarks
 * A plugin instance belongs to one app. When `assemble` throws, the instances are released, so a corrected config
 * can reuse them.
 *
 * @throws When `userConfig` is an already finalized config, or one of its plugin instances belongs to another app.
 */
export async function claimPluginInstances<T>(
	userConfig: EcoPagesUserConfig,
	configFilePath: string | undefined,
	assemble: () => Promise<T> | T,
): Promise<T> {
	assertUserConfig(userConfig, configFilePath);
	const pluginInstances = getPluginInstances(userConfig);
	if (pluginInstances.some((plugin) => finalizedPluginInstances.has(plugin))) {
		const source = configFilePath ? ` at ${configFilePath}` : '';
		throw new Error(
			`Ecopages config${source} reused plugin instances for another app. Export defineConfig(() => ({ ... })) so each app receives fresh integrations, processors, and loaders.`,
		);
	}
	for (const plugin of pluginInstances) finalizedPluginInstances.add(plugin);

	try {
		return await assemble();
	} catch (error) {
		for (const plugin of pluginInstances) finalizedPluginInstances.delete(plugin);
		throw error;
	}
}

/** An Integration as a production start runs it: the serve half `eco.serve.mjs` built, with no build half. */
class ServeOnlyIntegration extends IntegrationPlugin<unknown> {}

/**
 * Finalizes the serve config `eco.serve.mjs` recorded for the server graph `serverGraph`: the serve data of
 * {@link resolveServeConfig} and an app runtime with no build state.
 *
 * @remarks
 * It reads no config module and creates no build adapter, Processor or loader, so build code that needs a build runtime
 * fails (`requireBuildRuntime`). Each Integration is its serve half alone, and the stylesheet kinds are the ones the
 * build recorded (`recordedStylesheetKinds`), and so is the sitemap's Site Path (`sitemapPath`). The app root resolves from the graph's
 * folder, so the app is laid out from the bundle wherever it runs, and `ECOPAGES_BASE_URL` overrides the recorded
 * `baseUrl`.
 *
 * @throws When a request option is malformed, or Integration names or extensions repeat.
 */
export function finalizeServeConfig(
	serveConfig: ServeConfig,
	options: { serverGraph: ServerGraph; globalScriptResolution?: GlobalScriptResolution },
): EcoPagesAppConfig {
	const { serverGraph } = options;
	const {
		rootFromGraph,
		integrations: descriptors,
		stylesheets,
		sitemapPath,
		publicErrorPages,
		...fields
	} = serveConfig.data;
	const config = resolveServeConfig(
		{
			...fields,
			rootDir: path.resolve(serverGraph.dir, rootFromGraph),
			integrations: serveConfig.integrations.map(
				(serveIntegration, index) => new ServeOnlyIntegration({ serve: descriptors[index]!, serveIntegration }),
			),
		},
		{ serverGraph, configFilePath: path.join(serverGraph.dir, SERVE_CONFIG_FILENAME) },
	);
	config.recordedStylesheetKinds = stylesheets;
	config.sitemapPath = sitemapPath;
	config.recordedPublicErrorPages = publicErrorPages;
	config.recordedBaseUrl = fields.baseUrl;
	setProcessBasePath(config.basePath);
	setProcessBaseUrl(config.baseUrl);
	createAppRuntime(config, { globalScriptResolution: options.globalScriptResolution });
	return config;
}
