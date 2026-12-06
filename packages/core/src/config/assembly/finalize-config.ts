import { path } from '@ecopages/file-system/path';
import { getEcopagesEnv } from '../../env.ts';
import { isPathInside } from '../../utils/path-containment.ts';
import { fileSystem } from '@ecopages/file-system';
import { createAppRuntime } from './app-runtime.ts';
import { appLogger } from '../../global/app-logger.ts';
import { HTML_PAGES_INTEGRATION_NAME } from '../../html-pages/html-page-module.ts';
import { HtmlPagesPlugin } from '../../html-pages/html-pages.plugin.ts';
import type { AnyIntegrationPlugin } from '../../plugins/integration-plugin.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { invariant } from '../../utils/invariant.ts';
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
import { collectConfigModuleFiles, toProjectPath } from '../config-module-files.ts';
import { DEFAULT_ECO_CONFIG_FILENAME, resolveUserConfigRootDir } from '../resolve-eco-config-path.ts';
import type { ConfigModuleSource, EcoPagesUserConfig, FinalizeEcoPagesConfigOptions } from '../user-config-types.ts';
import { readProductionServerTemplates, type RecordedTemplate } from '../../build/server/server-modules-manifest.ts';
import { findStylesheetProcessor } from '../../plugins/stylesheet-kinds.ts';
import { CLIENT_OUTPUT_DIR, SERVER_BUNDLE_DIR } from '../../utils/resolve-entry-file.ts';
import { DEFAULT_PAGES_DIR } from '../../router/server/pages-dir.ts';
import { serverGraphBundleDir } from '../../deployment/server-graph.ts';

const finalizedPluginInstances = new WeakSet<object>();

/** Options that named a folder the framework used to treat as a role. */
const REMOVED_DIRECTORY_OPTIONS = ['layoutsDir', 'componentsDir'] as const;

function assertCsrfConfig(csrf: EcoPagesUserConfig['csrf']): void {
	if (csrf === undefined || csrf === false) return;
	if (!csrf || typeof csrf !== 'object' || Array.isArray(csrf)) {
		throw new Error('The csrf option must be false or an object with trustedOrigins.');
	}
	const { trustedOrigins } = csrf;
	if (trustedOrigins === undefined) return;
	if (!Array.isArray(trustedOrigins)) {
		throw new Error('csrf.trustedOrigins must be a list of HTTP(S) origins.');
	}
	for (const origin of trustedOrigins) {
		const url = typeof origin === 'string' ? URL.parse(origin) : null;
		if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:') || url.origin !== origin) {
			throw new Error(
				`Invalid csrf.trustedOrigins entry ${JSON.stringify(origin)}. Use the exact HTTP(S) origin without a path.`,
			);
		}
	}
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

	if ('configFilePath' in userConfig) {
		throw new Error(
			'finalizeEcoPagesConfig() takes the user config first: finalizeEcoPagesConfig(userConfig, { configFilePath }).',
		);
	}
}

/**
 * Treats an emitted `dist/server/eco.config.mjs` as living under the deploy root.
 *
 * @remarks
 * Production no longer rewrites `import.meta` to the source config, so the
 * emitted file's directory is `dist/server/`. The app root is the directory
 * that contains `dist/`, taken from the config path so a worker that reloads
 * the emitted file does not need `process.cwd()` to be the deploy root.
 */
function resolveEmittedConfigRootDir(
	rootDir: string,
	configFilePath: string,
	distDirName: string,
	cwd: string,
): string {
	const resolvedConfig = path.resolve(configFilePath);
	const serverDir = path.dirname(resolvedConfig);
	if (path.basename(serverDir) === SERVER_BUNDLE_DIR) {
		const emittedDistDir = path.dirname(serverDir);
		if (path.isAbsolute(distDirName)) {
			return path.resolve(distDirName) === emittedDistDir ? cwd : rootDir;
		}
		const normalizedDistDir = path.normalize(distDirName);
		const distSegments = normalizedDistDir.split('/').filter((segment) => segment !== '' && segment !== '.');
		const deployRoot = path.resolve(emittedDistDir, ...distSegments.map(() => '..'));
		if (path.resolve(deployRoot, distDirName) === emittedDistDir) {
			return deployRoot;
		}
	}
	const distCandidates = [path.resolve(cwd, distDirName), path.resolve(rootDir, distDirName)];
	const isEmitted = distCandidates.some((candidate) => isPathInside(resolvedConfig, candidate));
	if (!isEmitted) {
		return rootDir;
	}
	if (distCandidates.some((candidate) => isPathInside(rootDir, candidate) || rootDir === candidate)) {
		return cwd;
	}
	return rootDir;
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

function resolveBaseUrl(baseUrl: string | undefined): string {
	return (
		baseUrl || getEcopagesEnv('ECOPAGES_BASE_URL') || `http://${DEFAULT_ECOPAGES_HOSTNAME}:${DEFAULT_ECOPAGES_PORT}`
	);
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

/**
 * Appends the core HTML Pages Integration unless a user Integration owns `.html`.
 *
 * @remarks
 * It goes last so the first-extension fallback for missing semantic templates,
 * and the shell resolution order of existing apps, stay unchanged.
 */
function withHtmlPagesIntegration(integrations: AnyIntegrationPlugin[]): AnyIntegrationPlugin[] {
	if (integrations.some((integration) => integration.extensions.includes('.html'))) {
		return integrations;
	}

	return [...integrations, new HtmlPagesPlugin()];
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

function indexByName<T extends { name: string }>(kind: string, items: T[] | undefined): Map<string, T> {
	const index = new Map<string, T>();
	for (const item of items ?? []) {
		if (index.has(item.name)) {
			throw new Error(`${kind} with name "${item.name}" already exists`);
		}
		index.set(item.name, item);
	}
	return index;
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

/**
 * Whether `configFilePath` names a config module `ecopages build` emitted rather than a source module: the config of
 * the server graph a production start runs, or a file under `distDir`.
 */
function isEmittedConfigModule(
	configFilePath: string,
	rootDir: string,
	distDir: string,
	serverGraphDir: string | undefined,
): boolean {
	return serverGraphDir !== undefined || isPathInside(path.resolve(configFilePath), path.resolve(rootDir, distDir));
}

/**
 * @remarks
 * Scans only a config module loaded from source. An emitted config ({@link isEmittedConfigModule}) is a bundle
 * that no build cache reads, and an in-memory config has no file to scan.
 */
async function resolveConfigModuleFiles(
	configFilePath: string,
	loadedFromFile: boolean,
	rootDir: string,
	distDir: string,
	source: ConfigModuleSource | undefined,
	serverGraphDir: string | undefined,
): Promise<string[]> {
	if (source) {
		const root = path.resolve(rootDir);
		const realRoot = fileSystem.exists(root) ? fileSystem.realpath(root) : root;
		const projectFiles = source.moduleFiles.flatMap((file) => toProjectPath(file, realRoot, root) ?? []);
		return [...new Set([path.resolve(source.configFile), ...projectFiles])];
	}
	if (
		!loadedFromFile ||
		isEmittedConfigModule(configFilePath, rootDir, distDir, serverGraphDir) ||
		!fileSystem.exists(configFilePath)
	) {
		return [configFilePath];
	}
	return await collectConfigModuleFiles(configFilePath, rootDir);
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
function assertMaxRequestBodySize(size: number | undefined): void {
	if (size === undefined || size > 0) return;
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

/**
 * @remarks
 * A config a server graph runs takes its layout from the graph's bundle: relative paths resolve against the build's
 * working directory in the graph's frame, and the output directory is the folder that holds the graph. Any other
 * config resolves against the given working directory.
 */
function resolveAppLayout(
	userConfig: EcoPagesUserConfig,
	options: FinalizeEcoPagesConfigOptions,
): { rootDir: string; directories: ReturnType<typeof resolveDirectories>; configFilePath: string } {
	const { serverGraph } = options;
	const cwd = serverGraph?.cwd ?? options.cwd ?? path.cwd();
	const directories = resolveDirectories(userConfig);
	const rootDir = resolveUserConfigRootDir(userConfig.rootDir, cwd);
	const configFilePath = options.configFilePath
		? path.resolve(cwd, options.configFilePath)
		: path.join(rootDir, DEFAULT_ECO_CONFIG_FILENAME);
	if (serverGraph) {
		directories.distDir = path.relative(rootDir, serverGraphBundleDir(serverGraph)) || '.';
		return { rootDir, directories, configFilePath };
	}
	return {
		rootDir: resolveEmittedConfigRootDir(rootDir, configFilePath, directories.distDir, cwd),
		directories,
		configFilePath,
	};
}

/**
 * Turns an `eco.config.ts` user config into the app config that every runtime path consumes.
 *
 * @remarks
 * This is the only finalization path; {@link loadEcoPagesConfig} and `createApp()` both
 * end here. In order, it:
 *
 * 1. applies defaults (`baseUrl` falls back to `ECOPAGES_BASE_URL`, then `http://localhost:3000`),
 * 2. appends the HTML Pages Integration and rejects duplicate Integration names and extensions,
 * 3. resolves absolute paths, including the semantic `html.*` and error-page templates,
 * 4. assembles one app runtime on the config, with the app-owned build adapter, build manifest, and
 *    build queue.
 *
 * Every call returns a new config; nothing is cached.
 *
 * App code never calls this: it exports `defineConfig(...)` and `createApp()` finalizes it.
 * Workspace packages and tests import it from `@ecopages/core/config`. That subpath is published, but
 * keep this function out of user-facing docs.
 *
 * @throws When `userConfig` is an already finalized config; when Integration names or
 * extensions, or Processor or loader names, repeat; when a semantic
 * template matches more than one extension.
 */
export async function finalizeEcoPagesConfig(
	userConfig: EcoPagesUserConfig,
	options: FinalizeEcoPagesConfigOptions = {},
): Promise<EcoPagesAppConfig> {
	assertUserConfig(userConfig, options.configFilePath);
	const pluginInstances = getPluginInstances(userConfig);
	if (pluginInstances.some((plugin) => finalizedPluginInstances.has(plugin))) {
		const source = options.configFilePath ? ` at ${options.configFilePath}` : '';
		throw new Error(
			`Ecopages config${source} reused plugin instances for another app. Export defineConfig(() => ({ ... })) so each app receives fresh integrations, processors, and loaders.`,
		);
	}
	for (const plugin of pluginInstances) finalizedPluginInstances.add(plugin);

	try {
		const { serverGraph } = options;
		const { rootDir, directories, configFilePath } = resolveAppLayout(userConfig, options);
		assertRequestOptions(userConfig);
		const integrations = withHtmlPagesIntegration(userConfig.integrations ?? []);
		const partialConfig: Omit<EcoPagesAppConfig, 'absolutePaths'> = {
			baseUrl: resolveBaseUrl(userConfig.baseUrl),
			rootDir,
			...directories,
			robotsTxt: userConfig.robotsTxt ?? { preferences: { '*': [] } },
			sitemap: resolveSitemap(userConfig.sitemap),
			defaultMetadata: {
				title: 'Ecopages',
				description: 'This is a static site generated with Ecopages',
				...userConfig.defaultMetadata,
			},
			integrations,
			templatesExt: collectTemplateExtensions(integrations),
			processors: indexByName('Processor', userConfig.processors),
			loaders: indexByName('Loader', userConfig.loaders),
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
			build: { standalone: resolveStandalone(userConfig.build?.standalone) },
		};
		findStylesheetProcessor(partialConfig.processors.values());
		const config: EcoPagesAppConfig = {
			...partialConfig,
			absolutePaths: createAbsolutePaths(
				partialConfig,
				configFilePath,
				await resolveConfigModuleFiles(
					configFilePath,
					options.configFilePath !== undefined,
					rootDir,
					partialConfig.distDir,
					options.source,
					serverGraph?.dir,
				),
				options.source,
				serverGraph?.dir,
			),
		};

		createAppRuntime(config, { globalScriptResolution: options.globalScriptResolution });

		return config;
	} catch (error) {
		for (const plugin of pluginInstances) finalizedPluginInstances.delete(plugin);
		throw error;
	}
}
