import { path } from '@ecopages/file-system/path';

import { fileSystem } from '@ecopages/file-system';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { isEcopagesEnvEnabled } from '../../env.ts';
import { appLogger } from '../../global/app-logger.ts';
import { startupTrace } from '../../diagnostics/startup-trace.ts';
import { DevTransformBundler, type CompiledDevModule } from './dev-transform-bundler.ts';
import { ModuleVersions } from './dev-module-versions.ts';
import { readBrowserImports } from './dev-transform-import-rewriter.ts';
import { getDevelopmentStylesheetService } from '../stylesheets/development-stylesheet.service.ts';
import { contentHash } from '../../utils/content-hash.ts';
import { clearProjectModuleResolverCaches } from '../../plugins/tsconfig-import-resolver.ts';
import { collectImportSites } from './dev-transform-import-rewriter.ts';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import { DevTransformVendorRegistry } from './dev-transform-vendor-registry.ts';
import { createOutdatedGraphResponse } from './dev-transform-vendor-response.ts';
import { DevTransformInstallStamp } from './dev-transform-install-stamp.ts';
import { getStylesheetKinds, type StylesheetKinds } from '../../plugins/stylesheet-kinds.ts';
import { RESOLVED_ASSETS_DIR } from '../../constants.ts';
import { GRAPH_VERSION_PARAM } from '../../hmr/hmr-asset-paths.ts';
import { compileStylesheetModule } from '../../assets/asset-processing-service/processors/stylesheet/stylesheet-module.ts';
import { resolveWorkspacePackageWatchRoots } from '../../watchers/workspace-package-watch-roots.ts';
import { resolveDevTransformModuleSourcePath, resolveDevTransformModuleUrl } from './dev-transform-url.ts';
import {
	BrowserModuleGraph,
	browserModuleKey,
	keysOfModule,
	type BrowserGraphCrawl,
	type BrowserModule,
	type BrowserModuleRef,
} from './dev-browser-module-graph.ts';
import { DevState, FRESHNESS_ROUNDS, hashIfExists, yieldToEventLoop } from './dev-state.ts';
import type { DevTransformBundleContributor, DevTransformBundleResult } from './types.ts';
import type { EcoBuildPlugin } from '../../build/contracts/build-types.ts';

/**
 * A request for a module whose source no longer exists, which answers `404`.
 *
 * @remarks
 * Its message names the module by its path from the app root, since the response body reaches the browser.
 */
class MissingModuleError extends Error {}

export type DevTransformServerOptions = {
	appConfig: EcoPagesAppConfig;
	contributors?: readonly DevTransformBundleContributor[];
	onModuleDependencies?: (modulePath: string, dependencies: string[]) => void;
	/** Called with the error message when a module fails to transpile, before the 500 response is returned. */
	onTransformError?: (message: string) => void;
	/** Called when a vendor graph rebuild changes or drops a file of the previous build, so connected pages can reload. */
	onVendorGraphChange?: () => void;
};

/** The rewrite of one compiled module for one vendor graph version, in flight or done. */
type ServedRewrite = { version: string; result: Promise<DevTransformBundleResult> };

/**
 * Serves per-module browser ESM during `ecopages dev`.
 *
 * @remarks
 * Each module is compiled once into the {@link BrowserModuleGraph}, which the crawl and the response share, and its
 * imports are rewritten to dev-transform and vendor URLs when it is served. One {@link DevState} generation decides
 * what is current for the modules and the vendor graph alike.
 */
export class DevTransformServer {
	private readonly appConfig: EcoPagesAppConfig;
	private readonly bundler: DevTransformBundler;
	private readonly vendorRegistry: DevTransformVendorRegistry;
	private readonly contributors: DevTransformBundleContributor[] = [];
	private readonly onModuleDependencies?: (modulePath: string, dependencies: string[]) => void;
	private readonly onTransformError?: (message: string) => void;
	private readonly failedSources = new Map<string, string>();
	private readonly urlToSource = new Map<string, string>();
	private readonly sourceToUrl = new Map<string, string>();
	private readonly state = new DevState();
	/**
	 * The served form of each compiled module, which lives as long as the compile it rewrites.
	 *
	 * @remarks
	 * A rewrite that rejected is not kept: it fails on a vendor build, whose failure can pass while the compile
	 * stays current, so the next request rewrites again. The URLs of a rewrite name the vendor graph version it was
	 * written for, so a module is rewritten again when the graph moves to a new version, or when an imported module's
	 * version moved; see {@link DevTransformServer.rewrite}.
	 */
	private readonly served = new WeakMap<BrowserModule, ServedRewrite>();
	/** The hash of each compile's output, which the URL of the module names. */
	private readonly compiledVersions = new WeakMap<CompiledDevModule, string>();
	/**
	 * The module each source last compiled to, by cache key.
	 *
	 * @remarks
	 * A module whose compile fails keeps answering with it, so the importer still loads while the error shows in the
	 * page, and the next save that compiles replaces it. A module that never compiled answers `500`. The server only
	 * exists in `ecopages dev`, so it applies the rule of `keepsLastGoodOutput` without asking it.
	 */
	private readonly lastCompiled = new Map<string, { version: string; code: string }>();
	private readonly extraModuleRoots: readonly string[];
	private readonly stylesheetKinds: StylesheetKinds;
	private readonly installStamp: DevTransformInstallStamp;
	private readonly graph: BrowserModuleGraph;

	constructor(options: DevTransformServerOptions) {
		this.appConfig = options.appConfig;
		this.stylesheetKinds = getStylesheetKinds(options.appConfig);
		this.onModuleDependencies = options.onModuleDependencies;
		this.onTransformError = options.onTransformError;
		this.contributors.push(...(options.contributors ?? []));
		this.extraModuleRoots = resolveWorkspacePackageWatchRoots(this.appConfig.rootDir);
		this.installStamp = new DevTransformInstallStamp(this.appConfig.rootDir);
		this.vendorRegistry = new DevTransformVendorRegistry({
			appConfig: options.appConfig,
			state: this.state,
			resolveVendorBundlePlugins: () => this.resolveVendorBundlePlugins(),
			onVendorGraphChange: options.onVendorGraphChange,
		});
		for (const contributor of this.contributors) {
			const vendorEntries = contributor.getVendorEntries?.();
			if (vendorEntries) this.vendorRegistry.addKnownEntries(vendorEntries);
		}
		this.bundler = new DevTransformBundler({
			appConfig: options.appConfig,
			contributors: this.contributors,
			vendorRegistry: this.vendorRegistry,
			extraModuleRoots: this.extraModuleRoots,
		});
		this.graph = new BrowserModuleGraph({
			projectRoot: this.appConfig.rootDir,
			state: this.state,
			compileModule: (modulePath, variant, identity) => this.bundler.compileModule(modulePath, variant, identity),
			compileStylesheet: (modulePath) => this.compileStylesheet(modulePath),
			isStylesheet: (modulePath) => this.stylesheetKinds.isStylesheet(modulePath),
		});
	}

	registerModule(sourcePath: string): string {
		const normalized = path.resolve(sourcePath);
		const existing = this.sourceToUrl.get(normalized);
		if (existing) {
			return existing;
		}

		const url = resolveDevTransformModuleUrl(
			this.appConfig.absolutePaths.srcDir,
			normalized,
			this.extraModuleRoots,
		);
		this.sourceToUrl.set(normalized, url);
		this.urlToSource.set(url, normalized);
		return url;
	}

	getRegisteredSourcePath(moduleUrl: string): string | undefined {
		return this.urlToSource.get(moduleUrl);
	}

	addContributor(contributor: DevTransformBundleContributor): void {
		this.contributors.push(contributor);
		this.bundler.addContributor(contributor);
		const vendorEntries = contributor.getVendorEntries?.();
		if (vendorEntries) this.vendorRegistry.addKnownEntries(vendorEntries);
	}

	/**
	 * Crawls the Browser Scripts and builds the vendor graph before the first response.
	 *
	 * @remarks
	 * The graph holds the bare imports of the scripts' closure, the entries the Integration contributors declare and
	 * the entries the previous process persisted, and every graph builds once. No Page module is crawled here: a
	 * render crawls the modules it registers through {@link ensureBrowserGraph}, before its HTML is sent.
	 */
	async warmupBrowserGraph(options: { entryFiles: readonly string[] }): Promise<void> {
		const startedAt = performance.now();
		const crawl = await this.graph.crawl(options.entryFiles.map((file) => ({ path: file })));
		this.vendorRegistry.addEntrySources(crawl.entrySources);
		if (crawl.unreadable.length > 0) {
			appLogger.warn(
				`[dev-transform] The browser graph crawl could not compile ${crawl.unreadable.length} module(s); serving them reports the error:\n${crawl.unreadable.map(({ key, error }) => `${key}: ${error}`).join('\n')}`,
			);
		}
		await this.vendorRegistry.prebuildGraphs();
		appLogger.debug(
			`[dev-transform] Browser graph warmup found ${crawl.entrySources.length} bare imports across ${crawl.modules.size} modules (${crawl.unreadable.length} unreadable) in ${Math.round(performance.now() - startedAt)} ms`,
		);
	}

	/**
	 * Crawls the closure of modules a render or a request is about to send to the browser and builds the vendor
	 * graph until it holds every package in it.
	 *
	 * @remarks
	 * The HMR manager calls it when a render registers an entrypoint, before the HTML that loads it is sent, and a
	 * module request calls it before the module is served. The page then loads from a graph that already holds its
	 * whole static closure, literal dynamic imports and module Workers included, so a cold first visit does not
	 * reload. A module crawled before costs a walk of its compile and no compile; a graph that already holds every
	 * package does not build. Concurrent calls share module compiles and join one vendor build.
	 *
	 * An edit during the vendor build can change the closure, such as a module that now imports another package, so
	 * the closure is crawled again until a crawl is still current once its packages are built. After a bounded number
	 * of rounds the last crawl is returned; the module requests that follow crawl again.
	 */
	async ensureBrowserGraph(modules: readonly BrowserModuleRef[]): Promise<BrowserGraphCrawl> {
		for (let round = 1; ; round += 1) {
			const crawl = await this.graph.crawl(modules);
			await this.vendorRegistry.buildEntrySources(crawl.entrySources);
			if (this.graph.isCurrentCrawl(crawl) || round >= FRESHNESS_ROUNDS) return crawl;
			await yieldToEventLoop();
		}
	}

	/**
	 * Rewrites the imports of browser ESM `code`, as the dev transform server does for a module it serves.
	 *
	 * @remarks
	 * The rules are those of a transpiled module: a bare import becomes its vendor URL, with named imports of a
	 * CommonJS vendor read from its default export, and a project import becomes its dev-transform URL.
	 * `importerPath` resolves relative imports.
	 */
	async rewriteImports(code: string, importerPath: string): Promise<string> {
		return (await this.rewriteAtStableVersion(code, importerPath)).code;
	}

	/**
	 * Rewrites `code` for the vendor graph version it ends at, so the URLs it writes are those a document rendered
	 * now loads, with the module versions of the closure of the project modules it imports.
	 *
	 * @remarks
	 * A vendor build the rewrite waits for can commit a new graph version. URLs written for the version it started
	 * at would be refused, so it rewrites again at the version it ends at. The project modules it imports are
	 * crawled first, so a module is named by the version the importers of the same module in the graph name, one
	 * for each path and variant.
	 */
	private async rewriteAtStableVersion(
		code: string,
		importerPath: string,
	): Promise<{ code: string; dependencies: string[] }> {
		const targets = readBrowserImports(code, importerPath, this.appConfig.rootDir).imports.flatMap(({ target }) =>
			target?.kind === 'module' ? [{ path: target.path, variant: target.variant }] : [],
		);
		for (let round = 1; ; round += 1) {
			const crawl = targets.length > 0 ? await this.ensureBrowserGraph(targets) : undefined;
			const version = this.vendorRegistry.graphVersion;
			const rewritten = await this.bundler.rewriteImports(
				code,
				importerPath,
				version,
				this.moduleVersions(crawl).lookup,
			);
			if (this.vendorRegistry.graphVersion === version || round >= FRESHNESS_ROUNDS) return rewritten;
		}
	}

	/**
	 * Returns the URL a bare import of `specifier` from the module at `importerPath` is served at.
	 *
	 * @remarks
	 * It is the URL the import rewriter writes, so a script that links the package shares one module instance with
	 * the modules that import it, and a Page module is named by the version a module that imports it names.
	 */
	async resolveImportUrl(specifier: string, importerPath: string): Promise<string> {
		const source = `import ${JSON.stringify(specifier)};`;
		const { code } = await this.rewriteAtStableVersion(source, importerPath);
		const [site] = collectImportSites(parseModuleSource(importerPath, code, { lang: 'js' }).program);
		if (!site) throw new Error(`[dev-transform] Could not resolve ${specifier} from ${importerPath}.`);
		return site.specifier;
	}

	private async resolveVendorBundlePlugins(): Promise<readonly EcoBuildPlugin[]> {
		const plugins: EcoBuildPlugin[] = [];
		for (const contributor of this.contributors) {
			if (!contributor.getVendorBundlePlugins) {
				continue;
			}

			plugins.push(...(await contributor.getVendorBundlePlugins()));
		}

		return plugins;
	}

	/** The version of the vendor files a page rendered now loads; see {@link DevTransformVendorRegistry.graphVersion}. */
	getVendorGraphVersion(): string {
		return this.vendorRegistry.graphVersion;
	}

	/** Whether `pathname` is the URL of a vendor file, an entry or a chunk. */
	isVendorOutputUrl(pathname: string): boolean {
		return this.vendorRegistry.isOutputUrl(pathname);
	}

	/** Makes an outdated request for the vendor entry at `pathname` reload the document; see {@link DevTransformVendorRegistry.markReloadOnOutdated}. */
	markReloadOnOutdated(pathname: string): void {
		this.vendorRegistry.markReloadOnOutdated(pathname);
	}

	/** The vendor URL of the Dev Toolbar entry now; see {@link DevTransformVendorRegistry.getToolbarUrl}. */
	getToolbarVendorUrl(): string | undefined {
		return this.vendorRegistry.getToolbarUrl();
	}

	/** The latest build error of the vendor entry served at `url`; see {@link DevTransformVendorRegistry.getEntryFailure}. */
	getVendorFailure(url: string): Error | undefined {
		return this.vendorRegistry.getEntryFailure(url);
	}

	/** Module and vendor request failures since the last {@link clearFailures}. */
	getFailureMessages(): string[] {
		return [...new Set(this.failedSources.values())];
	}

	/**
	 * @remarks
	 * A failure is recorded under the requested module, but its cause can be another file, or the module can
	 * be removed. The HMR manager therefore clears every failure on each file change; a module that still
	 * fails records its error again on its next request.
	 */
	clearFailures(): void {
		this.failedSources.clear();
	}

	getWatchedModules(): ReadonlyMap<string, string> {
		return this.urlToSource;
	}

	/**
	 * Records that a file changed, so every compile that read it, as a module or as an input its plugins watched or
	 * inlined, is compiled again, including one still running.
	 *
	 * @remarks
	 * The project module resolvers forget their lookups too, since a created or deleted file changes what an import
	 * resolves to. A file that no longer exists is also forgotten: its compiles and its last compiled module are dropped, so a
	 * renamed or regenerated module does not keep the outputs of its retired path for the rest of the session.
	 */
	invalidateSource(sourcePath: string): void {
		this.state.fileChanged(sourcePath);
		clearProjectModuleResolverCaches();
		if (fileSystem.exists(sourcePath)) return;
		this.graph.evict(sourcePath);
		for (const key of keysOfModule(this.lastCompiled.keys(), sourcePath)) this.lastCompiled.delete(key);
	}

	/**
	 * Records that the data behind the modules `plugins` provide changed, so every compile that inlined one of them is
	 * compiled again, including one still running.
	 *
	 * @remarks
	 * A Processor's plugins resolve modules from its data, such as a content collection's generated entries module,
	 * whose file no watcher reports.
	 */
	markPluginModulesStale(plugins: readonly string[]): void {
		for (const plugin of plugins) this.state.pluginChanged(plugin);
	}

	/**
	 * Drops every compiled module and vendor build, keeping the known vendor entries.
	 *
	 * @remarks
	 * The HMR manager calls it after an Integration's setup, which can change the plugins of the app, of a contributor
	 * and of the vendor builds, and it runs on an install change. It resets the {@link DevState} through the vendor
	 * registry, so compiles and builds already running are neither cached nor served.
	 */
	invalidateAll(): void {
		this.vendorRegistry.invalidateAll();
		this.failedSources.clear();
	}

	reset(): void {
		this.urlToSource.clear();
		this.sourceToUrl.clear();
		this.lastCompiled.clear();
		this.invalidateAll();
	}

	/**
	 * @remarks
	 * An asset request first checks whether packages were installed since the last one, and if so invalidates
	 * every compiled module and vendor graph, so an install during the session takes effect without a restart.
	 */
	async tryHandleRequest(request: Request): Promise<Response | null> {
		const url = new URL(request.url);
		if (url.pathname.startsWith(`/${RESOLVED_ASSETS_DIR}/`) && this.installStamp.changed()) {
			appLogger.info('[dev-transform] Installed packages changed; rebuilding browser modules and vendors');
			this.invalidateAll();
		}

		const requestedVersion = url.searchParams.get(GRAPH_VERSION_PARAM);
		const vendorResponse = await this.vendorRegistry.tryHandleVendorRequest(
			url.pathname,
			request.headers.get('If-None-Match'),
			requestedVersion,
		);
		if (vendorResponse) {
			await this.recordVendorOutcome(url.pathname, vendorResponse);
			return vendorResponse;
		}

		const sourcePath = this.urlToSource.get(url.pathname) ?? this.resolveSourcePathFromModuleUrl(url.pathname);
		if (!sourcePath) {
			return null;
		}

		const vendorGraphVersion = this.vendorRegistry.graphVersion;
		if (requestedVersion !== null && requestedVersion !== vendorGraphVersion) {
			return createOutdatedGraphResponse();
		}
		return this.serveModule(url, sourcePath, vendorGraphVersion);
	}

	/**
	 * Serves the module at `sourcePath` for the vendor graph version `vendorGraphVersion`, which the response is
	 * refused for when the graph has moved by the time the module is rewritten.
	 */
	private async serveModule(url: URL, sourcePath: string, vendorGraphVersion: string): Promise<Response> {
		const variant = url.searchParams.get('eco-variant') ?? undefined;
		startupTrace.beginDevClientTransform();
		const startedAt = performance.now();
		try {
			const entry = await this.materialize(sourcePath, variant, vendorGraphVersion);
			this.failedSources.delete(path.resolve(sourcePath));
			if (this.vendorRegistry.graphVersion !== vendorGraphVersion) {
				return createOutdatedGraphResponse();
			}
			if (isEcopagesEnvEnabled('ECOPAGES_STARTUP_TRACE')) {
				appLogger.debug(
					`[dev-transform] materialize path=${url.pathname} bytes=${entry.code.length} durationMs=${Math.round(performance.now() - startedAt)}`,
				);
			}
			return this.createJavaScriptResponse(entry.code);
		} catch (error) {
			if (error instanceof MissingModuleError) {
				return new Response(error.message, {
					status: 404,
					headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store, must-revalidate' },
				});
			}
			const message = error instanceof Error ? error.message : String(error);
			this.recordFailure(path.resolve(sourcePath), message);
			const lastCompiled = fileSystem.exists(sourcePath)
				? this.lastCompiled.get(browserModuleKey(sourcePath, variant))
				: undefined;
			if (this.vendorRegistry.graphVersion !== vendorGraphVersion) {
				return createOutdatedGraphResponse();
			}
			if (lastCompiled?.version === vendorGraphVersion) {
				return this.createJavaScriptResponse(lastCompiled.code);
			}
			return new Response(message, {
				status: 500,
				headers: {
					'Content-Type': 'text/plain',
					'Cache-Control': 'no-store, must-revalidate',
				},
			});
		} finally {
			startupTrace.endDevClientTransform();
		}
	}

	/**
	 * Records a failed vendor response as a build error, and clears the record of one that succeeded.
	 *
	 * @remarks
	 * The Dev Toolbar's failure is not recorded: the app builds without it, so no page shows a build error for it.
	 */
	private async recordVendorOutcome(pathname: string, response: Response): Promise<void> {
		if (response.status !== 500) {
			this.failedSources.delete(pathname);
		} else if (!this.vendorRegistry.isToolbarEntryUrl(pathname)) {
			this.recordFailure(pathname, await response.clone().text());
		}
	}

	private recordFailure(source: string, message: string): void {
		this.failedSources.set(source, message);
		this.onTransformError?.(message);
	}

	private resolveSourcePathFromModuleUrl(moduleUrl: string): string | undefined {
		const discoveredSourcePath = resolveDevTransformModuleSourcePath(
			this.appConfig.absolutePaths.srcDir,
			moduleUrl,
			this.extraModuleRoots,
			this.stylesheetKinds,
		);
		if (!discoveredSourcePath) {
			return undefined;
		}

		this.registerModule(discoveredSourcePath);
		return path.resolve(discoveredSourcePath);
	}

	private createJavaScriptResponse(code: string): Response {
		return new Response(code, {
			headers: {
				'Content-Type': 'application/javascript',
				'Cache-Control': 'no-store, must-revalidate',
			},
		});
	}

	/**
	 * Compiles a stylesheet import into the module of its processed CSS, as server builds and bundles do.
	 *
	 * @remarks
	 * The stylesheets its CSS inlined are not reported as module dependencies: an edit to one reaches this module
	 * through the development stylesheet service, which plans the importing stylesheet as changed when its output does.
	 * Reporting them would send the partial itself to HMR, which no served module imports.
	 */
	private async compileStylesheet(sourcePath: string): Promise<{ code: string }> {
		try {
			return { code: (await compileStylesheetModule(this.appConfig, sourcePath)).code };
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			throw new Error(`[dev-transform] Failed to compile stylesheet ${sourcePath}: ${message}`, { cause: error });
		}
	}

	/**
	 * Serves a module once the vendor graph holds every package of its closure.
	 *
	 * @remarks
	 * The response is the rewrite of the module's compile in the {@link BrowserModuleGraph}, the one its crawl read,
	 * so a first visit compiles each module once. It is sent only if that compile is still current when the rewrite
	 * is done, and only if the source still has the hash it compiled then, so a save the watcher has not reported yet is
	 * compiled first too. A compile error is reported on the same terms, so a failure of a source fixed meanwhile is
	 * not. Otherwise the module is served again, a bounded number of times with the event loop running
	 * in between. A module whose source no longer exists answers `404`.
	 */
	private async materialize(
		sourcePath: string,
		variant: string | undefined,
		graphVersion: string,
	): Promise<{ code: string }> {
		const normalized = path.resolve(sourcePath);
		const key = browserModuleKey(normalized, variant);
		const isStylesheet = this.stylesheetKinds.isStylesheet(normalized);
		const ref = { path: normalized, variant };
		for (let round = 0; round < FRESHNESS_ROUNDS; round += 1) {
			const crawled = isStylesheet ? undefined : await this.ensureBrowserGraph([ref]);
			const module = crawled?.modules.get(key) ?? (await this.graph.get(ref));
			const versions = this.moduleVersions(crawled);
			const sourceHash = hashIfExists(normalized);
			if (sourceHash === undefined) {
				throw new MissingModuleError(
					`[dev-transform] Missing source module: /${path.relative(this.appConfig.rootDir, normalized)}`,
				);
			}
			const isCurrent = () =>
				this.graph.isCurrent(module) &&
				hashIfExists(normalized) === module.sourceHash &&
				(crawled === undefined || this.graph.isCurrentCrawl(crawled));
			if (module.sourceHash !== sourceHash) {
				this.state.fileChanged(normalized);
			} else if (module.error !== undefined) {
				if (isCurrent()) throw new Error(module.error);
			} else if (module.compiled) {
				const result = isStylesheet
					? { code: module.compiled.code }
					: await this.rewrite(normalized, module, module.compiled, graphVersion, versions);
				if (isCurrent()) {
					if (result.dependencies) this.onModuleDependencies?.(normalized, result.dependencies);
					this.lastCompiled.set(key, { version: graphVersion, code: result.code });
					return result;
				}
			}
			await yieldToEventLoop();
		}
		throw new Error(`[dev-transform] ${normalized} kept changing while it was served`);
	}

	/**
	 * The versions the URLs of the modules in `crawl` name; see {@link ModuleVersions}.
	 *
	 * @remarks
	 * A stylesheet is versioned by the output the development stylesheet service last produced for it, so an edit to
	 * one of its `@import` partials gives its importers a new URL.
	 */
	private moduleVersions(crawl: BrowserGraphCrawl | undefined): ModuleVersions {
		const stylesheets = getDevelopmentStylesheetService(this.appConfig);
		return new ModuleVersions({
			crawl,
			hashCompiled: (compiled) => {
				let version = this.compiledVersions.get(compiled);
				if (version === undefined) {
					version = contentHash(compiled.code, 16);
					this.compiledVersions.set(compiled, version);
				}
				return version;
			},
			leafVersion: (modulePath) => stylesheets.version(modulePath),
			sourceVersion: (modulePath) => hashIfExists(modulePath),
			isStylesheet: (modulePath) => this.stylesheetKinds.isStylesheet(modulePath),
		});
	}

	/**
	 * The rewrite of a compiled module for the versions `versions` names, reused only while the URLs it wrote are the
	 * ones those versions give.
	 *
	 * @remarks
	 * The importer's compile does not read the modules it imports, so an import whose output changed leaves the
	 * importer current. A rewrite another request has in flight is awaited and checked, not assumed current, since it
	 * started from a crawl of its own moment. A later rewrite replaces an earlier one that did not match.
	 */
	private async rewrite(
		sourcePath: string,
		module: BrowserModule,
		compiled: CompiledDevModule,
		graphVersion: string,
		versions: ModuleVersions,
	): Promise<DevTransformBundleResult> {
		for (;;) {
			const previous = this.served.get(module);
			if (previous?.version !== graphVersion) break;
			const result = await previous.result;
			if (this.isServedCurrent(result, versions)) return result;
			if (this.served.get(module) === previous) this.served.delete(module);
		}
		const rewriting = this.bundler.rewriteCompiledModule(sourcePath, compiled, graphVersion, versions.lookup);
		const served: ServedRewrite = { version: graphVersion, result: rewriting };
		this.served.set(module, served);
		rewriting.catch(() => {
			if (this.served.get(module) === served) this.served.delete(module);
		});
		return rewriting;
	}

	private isServedCurrent(result: DevTransformBundleResult, versions: ModuleVersions): boolean {
		return (result.moduleVersions ?? []).every((use) => versions.version(use.path, use.variant) === use.version);
	}
}
