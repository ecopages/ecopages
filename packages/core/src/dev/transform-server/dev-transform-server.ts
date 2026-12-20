import { path } from '@ecopages/file-system/path';

import { fileSystem } from '@ecopages/file-system';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { isEcopagesEnvEnabled } from '../../env.ts';
import { appLogger } from '../../global/app-logger.ts';
import { startupTrace } from '../../diagnostics/startup-trace.ts';
import { DevTransformBundler, type CompiledDevModule } from './dev-transform-bundler.ts';
import { readBrowserImports, versionedDevTransformModuleUrl } from './dev-transform-import-rewriter.ts';
import { clearProjectModuleResolverCaches } from '../../plugins/tsconfig-import-resolver.ts';
import { collectImportSites } from './dev-transform-import-rewriter.ts';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import { DevTransformVendorRegistry, VendorGraphUnsettledError } from './dev-transform-vendor-registry.ts';
import { createOutdatedGraphResponse, createOutdatedModuleResponse } from './dev-transform-vendor-response.ts';
import { DevTransformInstallStamp } from './dev-transform-install-stamp.ts';
import { getStylesheetKinds, type StylesheetKinds } from '../../plugins/stylesheet-kinds.ts';
import { RESOLVED_ASSETS_DIR } from '../../constants.ts';
import { joinBasePath } from '../../utils/base-path.ts';
import { DEV_TRANSFORM_URL_PREFIX } from './dev-transform-url.ts';
import {
	createDevRecoveryScript,
	DEV_BUILD_VERSION_URL,
	DEV_RECOVERY_SCRIPT_URL,
} from '../../hmr/dev-recovery-script.ts';
import { BUILD_ERROR_PROBE_HEADER, GRAPH_VERSION_PARAM, MODULE_VERSION_PARAM } from '../../hmr/hmr-asset-paths.ts';
import { compileStylesheetModule } from '../../assets/asset-processing-service/processors/stylesheet/stylesheet-module.ts';
import { resolveWorkspacePackageWatchRoots } from '../../watchers/workspace-package-watch-roots.ts';
import { findWorkspaceRoot } from '../../utils/workspace-root.ts';
import { DevModuleAccess, type AuthorizedFile } from './dev-module-access.ts';
import { resolveDevTransformModuleSourcePath, resolveDevTransformModuleUrl } from './dev-transform-url.ts';
import {
	BrowserModuleGraph,
	browserModuleKey,
	keysOfModule,
	type BrowserGraphCrawl,
	type BrowserModule,
	type BrowserModuleRef,
} from './dev-browser-module-graph.ts';
import { canonicalPath, DevState, FRESHNESS_ROUNDS, yieldToEventLoop } from './dev-state.ts';
import type { DevTransformBundleContributor, DevTransformBundleResult } from './types.ts';
import type { EcoBuildPlugin } from '../../build/contracts/build-types.ts';
import type { VendorSnapshot } from '../../types/dev-transform-types.ts';

export type DevTransformServerOptions = {
	appConfig: EcoPagesAppConfig;
	contributors?: readonly DevTransformBundleContributor[];
	onModuleDependencies?: (modulePath: string, dependencies: string[]) => void;
	/** Called with the error message when a module fails to transpile, before the 500 response is returned. */
	onTransformError?: (message: string) => void;
	/** Called when a vendor graph rebuild changes or drops a file of the previous build, so connected pages can reload. */
	onVendorGraphChange?: () => void;
	/** The clock of the vendor registry's retry cooldown; a test moves it past the cooldown. */
	now?: () => number;
};

/**
 * What a module request found, before any effect of answering it: the module and the files its compile read, a
 * compile error, or a source that no longer exists.
 */
type ModuleOutcome =
	| { kind: 'served'; code: string; dependencies?: string[]; realPath: string }
	| { kind: 'failed'; message: string }
	| { kind: 'missing'; message: string };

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
	/**
	 * The modules whose current source failed to compile, by module key, with the version the failed revision had; see
	 * {@link moduleVersion}.
	 *
	 * @remarks
	 * A request that names that version is answered with the build error, as the first one was, and not refused as
	 * outdated, so the HMR client that imported it can tell a build error from a stale page. A change of the source ends it, whether it is the fix or another failed edit, because the failure then belongs to
	 * an earlier revision: the module's version moves on again, and the next compile records it if it fails.
	 */
	private readonly failedRevisions = new Map<string, string | undefined>();
	/**
	 * The build error each module last answered a request with `500` for, by the module's resolved source path, with the
	 * variant and the module version the request named; see {@link probeAnswer}.
	 *
	 * @remarks
	 * Unlike {@link failedRevisions} it outlives a change of the source, so a probe sent after the fix still finds the
	 * answer the failed import got. It holds only an error a request was answered with, never a failure answered with
	 * the last good bytes. It has one entry per source the server may read, whatever the variants requests name, so a
	 * request cannot grow it. The next `500` of the module replaces it, and a build of the same variant and version that
	 * serves, a reset or the removal of the module drops it.
	 */
	private readonly buildErrorAnswers = new Map<
		string,
		{ variant: string | undefined; version: string; message: string }
	>();
	/**
	 * The module each source last compiled to, by cache key, with the vendor graph version and the module version the
	 * bytes were written for.
	 *
	 * @remarks
	 * A module whose compile fails keeps answering with it, so the importer still loads while the error shows in the
	 * page, and the next save that compiles replaces it. It answers a request of the same two versions, or of none; a
	 * request that names another module version is not answered with it, since its imports name the versions it was
	 * written at. A module that never compiled answers `500`. The server only exists in `ecopages dev`, so it applies the
	 * rule of `keepsLastGoodOutput` without asking it. Each module keeps the real path it was compiled from, and answers
	 * only while the source still authorizes to that file, so a link moved to another file never answers with the
	 * module of the file it named before.
	 */
	private readonly lastCompiled = new Map<
		string,
		{ version: string; moduleVersion: string | undefined; code: string; realPath: string }
	>();
	/**
	 * Which files the server reads. The modules of installed packages it serves are each registered entrypoint of a
	 * package this process compiled, and each module one of them imports, allowed as it is compiled.
	 */
	private readonly access: DevModuleAccess;
	private readonly stylesheetKinds: StylesheetKinds;
	private readonly installStamp: DevTransformInstallStamp;
	private readonly graph: BrowserModuleGraph;

	constructor(options: DevTransformServerOptions) {
		this.appConfig = options.appConfig;
		this.stylesheetKinds = getStylesheetKinds(options.appConfig);
		this.onModuleDependencies = options.onModuleDependencies;
		this.onTransformError = options.onTransformError;
		this.contributors.push(...(options.contributors ?? []));
		this.access = new DevModuleAccess({
			srcDir: this.appConfig.absolutePaths.srcDir,
			workspacePackageRoots: resolveWorkspacePackageWatchRoots(this.appConfig.rootDir),
			workspaceRoot: findWorkspaceRoot(this.appConfig.rootDir),
		});
		this.installStamp = new DevTransformInstallStamp(this.appConfig.rootDir);
		this.vendorRegistry = new DevTransformVendorRegistry({
			appConfig: options.appConfig,
			state: this.state,
			resolveVendorBundlePlugins: () => this.resolveVendorBundlePlugins(),
			onVendorGraphChange: options.onVendorGraphChange,
			now: options.now,
		});
		for (const contributor of this.contributors) {
			const vendorEntries = contributor.getVendorEntries?.();
			if (vendorEntries) this.vendorRegistry.addKnownEntries(vendorEntries);
		}
		this.bundler = new DevTransformBundler({
			appConfig: options.appConfig,
			contributors: this.contributors,
			vendorRegistry: this.vendorRegistry,
			access: this.access,
		});
		this.graph = new BrowserModuleGraph({
			projectRoot: this.appConfig.rootDir,
			state: this.state,
			access: this.access,
			compileModule: (file, variant, identity) => this.bundler.compileModule(file, variant, identity),
			compileStylesheet: (file) => this.compileStylesheet(file),
			isStylesheet: (modulePath) => this.stylesheetKinds.isStylesheet(modulePath),
		});
	}

	/**
	 * Registers a browser entrypoint a render names, and returns its URL.
	 *
	 * @remarks
	 * The module is one the server names itself, a Page, a template or an Integration's runtime entry, so it is allowed
	 * at its real path wherever it lies ({@link DevModuleAccess.allowServedModule}), as are the modules its browser graph
	 * reaches as they are crawled. A package linked from outside the workspace is served this way, and no file of it
	 * that no graph reached.
	 */
	registerModule(sourcePath: string): string {
		this.access.allowServedModule(sourcePath);
		return this.mapModule(sourcePath);
	}

	/** The URL of the module at `sourcePath`, recorded both ways, without allowing it. */
	private mapModule(sourcePath: string): string {
		const normalized = path.resolve(sourcePath);
		const existing = this.sourceToUrl.get(normalized);
		if (existing) {
			return existing;
		}

		const url = resolveDevTransformModuleUrl(this.access, normalized);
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
		this.invalidateOnInstall();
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
		this.invalidateOnInstall();
		const targets = readBrowserImports(code, importerPath, this.appConfig.rootDir).imports.flatMap(({ target }) =>
			target?.kind === 'module' ? [{ path: target.path, variant: target.variant }] : [],
		);
		for (let round = 1; ; round += 1) {
			const crawl = targets.length > 0 ? await this.ensureBrowserGraph(targets) : undefined;
			const version = this.vendorRegistry.graphVersion;
			const rewritten = await this.bundler.rewriteImports(code, importerPath, version, this.moduleVersion);
			const isCurrent =
				this.vendorRegistry.graphVersion === version &&
				(crawl === undefined || this.graph.isCurrentCrawl(crawl));
			if (isCurrent || round >= FRESHNESS_ROUNDS) return rewritten;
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

			plugins.push(...(await contributor.getVendorBundlePlugins(this.access)));
		}

		return plugins;
	}

	/**
	 * The URL, without the vendor graph version, at which the browser imports the module a dev-transform `url` names
	 * as of now, or `undefined` for a URL that is not a module the server has read.
	 *
	 * @remarks
	 * It is the URL the importers of the module name, so an HMR update that imports it evaluates the module once,
	 * with the importers, and the browser keeps one instance of each module state; see {@link ModuleVersionIndex}.
	 */
	getModuleUrl(url: string): string | undefined {
		const parsed = URL.parse(url, 'http://localhost');
		if (parsed === null) return undefined;
		const { pathname, searchParams } = parsed;
		const sourcePath = this.urlToSource.get(pathname) ?? this.resolveSourcePathFromModuleUrl(pathname);
		if (!sourcePath) return undefined;
		const variant = searchParams.get('eco-variant') ?? undefined;
		const version = this.moduleVersion(sourcePath, variant);
		return version === undefined ? undefined : versionedDevTransformModuleUrl(pathname, version, variant);
	}

	/**
	 * The URL of {@link getModuleUrl} after the module's closure is crawled again, so the version it names comes from
	 * the module's edges as they are now and not from the last time something read them.
	 *
	 * @remarks
	 * An edit can add an import, which can close a cycle; a URL minted from the old edges would name a version the
	 * module no longer has, and the importers would import it at another.
	 */
	async getCurrentModuleUrl(url: string): Promise<string | undefined> {
		const parsed = URL.parse(url, 'http://localhost');
		if (parsed === null) return undefined;
		const sourcePath =
			this.urlToSource.get(parsed.pathname) ?? this.resolveSourcePathFromModuleUrl(parsed.pathname);
		if (sourcePath && !this.stylesheetKinds.isStylesheet(sourcePath)) {
			await this.ensureBrowserGraph([
				{ path: path.resolve(sourcePath), variant: parsed.searchParams.get('eco-variant') ?? undefined },
			]);
		}
		return this.getModuleUrl(url);
	}

	/** The version of the vendor files a page rendered now loads; see {@link DevTransformVendorRegistry.graphVersion}. */
	getVendorGraphVersion(): string {
		return this.vendorRegistry.graphVersion;
	}

	/** The state of the vendor graph now; see {@link DevTransformVendorRegistry.snapshot}. */
	getVendorSnapshot(): VendorSnapshot {
		return this.vendorRegistry.snapshot;
	}

	/** Whether the vendor graph is still in the state of `snapshot`. */
	isCurrentVendorSnapshot(snapshot: VendorSnapshot): boolean {
		return this.vendorRegistry.isCurrentSnapshot(snapshot);
	}

	/** Whether `pathname` was the URL of a vendor entry that an install moved; see {@link DevTransformVendorRegistry.isRetiredEntryUrl}. */
	isRetiredVendorEntryUrl(pathname: string): boolean {
		return this.vendorRegistry.isRetiredEntryUrl(pathname);
	}

	/** Whether `pathname` is the URL of a vendor file, an entry or a chunk. */
	isVendorOutputUrl(pathname: string): boolean {
		return this.vendorRegistry.isOutputUrl(pathname);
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
		for (const key of keysOfModule(this.failedRevisions.keys(), sourcePath)) {
			this.failedRevisions.delete(key);
			this.graph.unpinModuleVersion(key);
		}
		clearProjectModuleResolverCaches();
		if (fileSystem.exists(sourcePath)) return;
		this.graph.evict(sourcePath);
		for (const key of keysOfModule(this.lastCompiled.keys(), sourcePath)) this.lastCompiled.delete(key);
		this.buildErrorAnswers.delete(canonicalPath(sourcePath));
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
		this.failedRevisions.clear();
		this.buildErrorAnswers.clear();
		this.graph.unpinAllModuleVersions();
	}

	reset(): void {
		this.urlToSource.clear();
		this.sourceToUrl.clear();
		this.lastCompiled.clear();
		this.invalidateAll();
	}

	/**
	 * Invalidates every compiled module and vendor graph when packages were installed since the last check, so an
	 * install during the session takes effect without a restart.
	 *
	 * @remarks
	 * An asset request, a crawl a render starts and a resolution of an import for the HTML all check, so a document
	 * that resolves its runtimes after a fix sees the install it needs without a request for an asset in between.
	 */
	private invalidateOnInstall(): void {
		if (!this.installStamp.changed()) return;
		appLogger.info('[dev-transform] Installed packages changed; rebuilding browser modules and vendors');
		this.invalidateAll();
	}

	/**
	 * Whether `pathname` asks for an asset: a dev module or vendor at the origin root, or a built asset under the
	 * Base Path.
	 */
	private isAssetRequestPath(pathname: string): boolean {
		return (
			pathname.startsWith(`/${RESOLVED_ASSETS_DIR}/`) ||
			pathname.startsWith(joinBasePath(this.appConfig.basePath, `/${RESOLVED_ASSETS_DIR}/`))
		);
	}

	/**
	 * @remarks
	 * An asset request first checks whether packages were installed since the last one; see {@link invalidateOnInstall}.
	 */
	async tryHandleRequest(request: Request): Promise<Response | null> {
		const url = new URL(request.url);
		if (url.pathname === DEV_RECOVERY_SCRIPT_URL) {
			return this.createNoStoreResponse(createDevRecoveryScript(), 'application/javascript');
		}
		if (url.pathname === DEV_BUILD_VERSION_URL) {
			return this.createNoStoreResponse(this.vendorRegistry.graphVersion, 'text/plain');
		}
		if (this.isAssetRequestPath(url.pathname)) this.invalidateOnInstall();

		const requestedVersion = url.searchParams.get(GRAPH_VERSION_PARAM);
		if (this.vendorRegistry.isVendorRequestPath(url.pathname)) {
			return this.serveVendor(url.pathname, request.headers.get('If-None-Match'), requestedVersion);
		}

		if (!url.pathname.startsWith(`${DEV_TRANSFORM_URL_PREFIX}/`)) return null;
		const version = this.vendorRegistry.graphVersion;
		if (requestedVersion !== null && requestedVersion !== version) return createOutdatedGraphResponse();
		const sourcePath = this.urlToSource.get(url.pathname) ?? this.resolveSourcePathFromModuleUrl(url.pathname);
		if (!sourcePath) return null;
		const denied = this.deniedResponse(sourcePath);
		if (denied !== undefined) return denied;
		if (request.headers.has(BUILD_ERROR_PROBE_HEADER)) {
			const answer = this.probeAnswer(url, sourcePath);
			if (answer !== undefined) return answer;
		}
		return this.serveModule(url, sourcePath, version);
	}

	/**
	 * Answers a request for a vendor file, or `null` when no build holds it, as of the vendor graph version it was
	 * taken at.
	 *
	 * @remarks
	 * The version is checked once more after everything the request awaited, a build it waited for, a lookup that
	 * found nothing, the body of an error, and immediately before the outcome is recorded and the response chosen.
	 * A request that finds the graph moved gets the refusal of the new graph, not a miss that falls through to
	 * routing and not an error that no longer describes a file of the graph.
	 *
	 * Only `200` and `304` clear a recorded failure: a `409` refuses a request of an earlier graph and says nothing of
	 * the entry, so a stale page cannot clear an error a toolbar that connects later should still show. The Dev
	 * Toolbar's failure is not recorded, because the app builds without it and no page shows a build error for it.
	 */
	private async serveVendor(
		pathname: string,
		ifNoneMatch: string | null,
		requestedVersion: string | null,
	): Promise<Response | null> {
		const version = this.vendorRegistry.graphVersion;
		const response = await this.vendorRegistry.tryHandleVendorRequest(pathname, ifNoneMatch, requestedVersion);
		const failure = response?.status === 500 ? await response.clone().text() : undefined;
		if (this.vendorRegistry.graphVersion !== version) return createOutdatedGraphResponse();
		if (response?.status === 200 || response?.status === 304) {
			this.failedSources.delete(pathname);
		} else if (failure !== undefined && !this.vendorRegistry.isToolbarEntryUrl(pathname)) {
			this.recordFailure(pathname, failure);
		}
		return response;
	}

	/**
	 * The build error the module answered the request that named the same version, or `undefined` when the URL names
	 * another version or no build of it failed.
	 *
	 * @remarks
	 * The HMR client sends the probe after an import of a module failed, to tell a build error, which the page already
	 * shows, from a page that is stale and reloads. It asks about the URL it imported, so the answer is the one that
	 * import got, not a build of what the source holds now: a fix saved in between is not yet the module the URL
	 * names, and answering with it, or with the refusal of the version the fix moved the module to, would reload a page
	 * whose update of the fix is on its way. The answer is not reported to the page again, since the update of the
	 * fix has cleared the error it showed.
	 */
	private probeAnswer(url: URL, sourcePath: string): Response | undefined {
		const variant = url.searchParams.get('eco-variant') ?? undefined;
		const answered = this.buildErrorAnswers.get(canonicalPath(sourcePath));
		if (
			answered === undefined ||
			answered.variant !== variant ||
			answered.version !== this.answeredVersion(sourcePath, variant, url.searchParams.get(MODULE_VERSION_PARAM))
		) {
			return undefined;
		}
		return new Response(answered.message, {
			status: 500,
			headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store, must-revalidate' },
		});
	}

	/**
	 * Serves the module at `sourcePath` as of the vendor graph `version` the request was taken at.
	 *
	 * @remarks
	 * The request is one snapshot: what it answers, a module, a failure, a missing source, is decided from the state
	 * of `version`, and nothing is published unless the graph is still at it afterwards. The outcome is computed
	 * first and its effects, the recorded failure, the last compiled module and the module dependencies, happen only
	 * once it passes the gate, so a response that is refused leaves no trace of a state that is gone. A request whose
	 * vendor build resets kept discarding past their bound is refused the same way; see {@link VendorGraphUnsettledError}.
	 */
	private async serveModule(url: URL, sourcePath: string, version: string): Promise<Response> {
		const variant = url.searchParams.get('eco-variant') ?? undefined;
		startupTrace.beginDevClientTransform();
		const startedAt = performance.now();
		try {
			const outcome = await this.materialize(sourcePath, variant, version);
			if (this.vendorRegistry.graphVersion !== version) return createOutdatedGraphResponse();
			if (this.namesOutdatedModuleVersion(url, sourcePath, variant)) return createOutdatedModuleResponse();
			return this.publish(outcome, {
				sourcePath,
				variant,
				version,
				requestedModuleVersion: url.searchParams.get(MODULE_VERSION_PARAM),
				pathname: url.pathname,
				startedAt,
			});
		} catch (error) {
			if (error instanceof VendorGraphUnsettledError) return createOutdatedGraphResponse();
			throw error;
		} finally {
			startupTrace.endDevClientTransform();
		}
	}

	/**
	 * Whether the URL asks for a version of the module other than the one it has now.
	 *
	 * @remarks
	 * A URL names one module state, and the browser keeps one instance per URL. Bytes are written for the module's
	 * current version, so serving them at an earlier one would let a module of a cycle evaluate under two URLs:
	 * the held request imports the current version of its importers, and they import it at the current one. The
	 * request is refused instead, after everything it awaited and before any effect, whatever it found. A module
	 * the index holds no version for, such as one whose compile failed, names none to compare.
	 */
	private namesOutdatedModuleVersion(url: URL, sourcePath: string, variant: string | undefined): boolean {
		const requested = url.searchParams.get(MODULE_VERSION_PARAM);
		if (requested === null) return false;
		if (this.failedRevisions.get(browserModuleKey(sourcePath, variant)) === requested) return false;
		const current = this.moduleVersion(sourcePath, variant);
		return current !== undefined && current !== requested;
	}

	/** Applies the effects of `outcome` and builds its response; the caller has checked the snapshot is current. */
	private publish(
		outcome: ModuleOutcome,
		request: {
			sourcePath: string;
			variant: string | undefined;
			version: string;
			requestedModuleVersion: string | null;
			pathname: string;
			startedAt: number;
		},
	): Response {
		const { sourcePath, variant, version, requestedModuleVersion } = request;
		const key = browserModuleKey(sourcePath, variant);
		if (outcome.kind === 'missing') {
			return new Response(outcome.message, {
				status: 404,
				headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store, must-revalidate' },
			});
		}
		if (outcome.kind === 'served') {
			this.failedSources.delete(path.resolve(sourcePath));
			this.failedRevisions.delete(key);
			this.forgetBuildError(sourcePath, variant, requestedModuleVersion);
			this.graph.unpinModuleVersion(key);
			if (outcome.dependencies) this.onModuleDependencies?.(path.resolve(sourcePath), outcome.dependencies);
			this.lastCompiled.set(key, {
				version,
				moduleVersion: this.moduleVersion(sourcePath, variant),
				code: outcome.code,
				realPath: outcome.realPath,
			});
			if (isEcopagesEnvEnabled('ECOPAGES_STARTUP_TRACE')) {
				appLogger.debug(
					`[dev-transform] materialize path=${request.pathname} bytes=${outcome.code.length} durationMs=${Math.round(performance.now() - request.startedAt)}`,
				);
			}
			return this.createJavaScriptResponse(outcome.code);
		}
		this.recordFailure(path.resolve(sourcePath), outcome.message);
		const failedVersion = this.answeredVersion(sourcePath, variant, requestedModuleVersion);
		this.failedRevisions.set(key, failedVersion);
		const lastCompiled = this.lastCompiledOf(sourcePath, key);
		if (lastCompiled?.version === version && lastCompiled.moduleVersion !== undefined) {
			this.graph.pinModuleVersion(key, Number(lastCompiled.moduleVersion));
		}
		if (
			lastCompiled?.version === version &&
			(requestedModuleVersion === null || requestedModuleVersion === lastCompiled.moduleVersion)
		) {
			return this.createJavaScriptResponse(lastCompiled.code);
		}
		this.rememberBuildError(sourcePath, variant, failedVersion, outcome.message);
		return new Response(outcome.message, {
			status: 500,
			headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store, must-revalidate' },
		});
	}

	/** Records the build error a request was answered `500` for; see {@link buildErrorAnswers}. */
	private rememberBuildError(
		sourcePath: string,
		variant: string | undefined,
		version: string | undefined,
		message: string,
	): void {
		if (version !== undefined) this.buildErrorAnswers.set(canonicalPath(sourcePath), { variant, version, message });
	}

	/** Drops the recorded build error when a build of the version and variant it names serves; see {@link buildErrorAnswers}. */
	private forgetBuildError(sourcePath: string, variant: string | undefined, requestedVersion: string | null): void {
		const key = canonicalPath(sourcePath);
		const answered = this.buildErrorAnswers.get(key);
		if (
			answered !== undefined &&
			answered.variant === variant &&
			answered.version === this.answeredVersion(sourcePath, variant, requestedVersion)
		) {
			this.buildErrorAnswers.delete(key);
		}
	}

	/**
	 * The version a request for a module effectively named: the one in its URL, or the module's current one when the
	 * URL names none. Recording, probing and dropping a build error all compare by it; see {@link buildErrorAnswers}.
	 */
	private answeredVersion(
		sourcePath: string,
		variant: string | undefined,
		requested: string | null,
	): string | undefined {
		return requested ?? this.moduleVersion(sourcePath, variant);
	}

	/** The last module `sourcePath` compiled to, while it still authorizes to the file that module was compiled from. */
	private lastCompiledOf(sourcePath: string, key: string) {
		const lastCompiled = this.lastCompiled.get(key);
		if (lastCompiled === undefined || this.access.authorize(sourcePath)?.realPath !== lastCompiled.realPath) {
			return undefined;
		}
		return lastCompiled;
	}

	private recordFailure(source: string, message: string): void {
		this.failedSources.set(source, message);
		this.onTransformError?.(message);
	}

	private resolveSourcePathFromModuleUrl(moduleUrl: string): string | undefined {
		const discoveredSourcePath = resolveDevTransformModuleSourcePath(this.access, moduleUrl, this.stylesheetKinds);
		if (!discoveredSourcePath) {
			return undefined;
		}

		this.mapModule(discoveredSourcePath);
		return path.resolve(discoveredSourcePath);
	}

	/**
	 * The answer to a request for a module the server may not read now, or `undefined` when it may.
	 *
	 * @remarks
	 * Checked on every request, for a registered URL too, so a link retargeted since is judged by its new target. The
	 * URL is the dev transform's, so it answers a plain `404` rather than reaching the routes: one for a module that no
	 * longer exists, or one that names the file by its path from the app root and no more.
	 */
	private deniedResponse(sourcePath: string): Response | undefined {
		if (this.access.authorize(sourcePath) !== undefined) return undefined;
		return this.missingModuleResponse(this.unservedMessage(sourcePath));
	}

	private unservedMessage(sourcePath: string): string {
		return fileSystem.exists(sourcePath)
			? `[dev-transform] Not served: ${this.rootRelative(sourcePath)} lies outside the files the dev server may read`
			: this.missingModuleMessage(sourcePath);
	}

	private missingModuleMessage(sourcePath: string): string {
		return `[dev-transform] Missing source module: ${this.rootRelative(sourcePath)}`;
	}

	/** `sourcePath` as a browser may see it: relative to the app root, so no folder of the machine reaches it. */
	private rootRelative(sourcePath: string): string {
		return `/${path.relative(this.appConfig.rootDir, path.resolve(sourcePath))}`;
	}

	private missingModuleResponse(message: string): Response {
		return new Response(message, {
			status: 404,
			headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store, must-revalidate' },
		});
	}

	private createJavaScriptResponse(code: string): Response {
		return this.createNoStoreResponse(code, 'application/javascript');
	}

	private createNoStoreResponse(body: string, contentType: string): Response {
		return new Response(body, {
			headers: { 'Content-Type': contentType, 'Cache-Control': 'no-store, must-revalidate' },
		});
	}

	/**
	 * Compiles a stylesheet import into the module of its processed CSS, as server builds and bundles do.
	 *
	 * @remarks
	 * The stylesheets its CSS inlined are not reported as module dependencies: an edit to one reaches this module
	 * through the development stylesheet service, which plans the importing stylesheet as changed when its output does.
	 * Reporting them would send the partial itself to HMR, which no served module imports.
	 *
	 * The stylesheet is authorized before it is read, as a script module is (`DevTransformBundler.compileModule`), and
	 * compiled from the real path that check returned: its content, and the name its CSS Module classes are scoped by,
	 * which is the path the server build compiles it from, since Rolldown follows symlinks. A server render and the
	 * browser module therefore name the classes of a stylesheet a symlink reaches alike.
	 */
	private async compileStylesheet(file: AuthorizedFile): Promise<{ code: string }> {
		try {
			return { code: (await compileStylesheetModule(this.appConfig, file.realPath)).code };
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			throw new Error(`[dev-transform] Failed to compile stylesheet ${file.requestedPath}: ${message}`, {
				cause: error,
			});
		}
	}

	/**
	 * Finds what a module request answers once the vendor graph holds every package of its closure.
	 *
	 * @remarks
	 * The outcome is the rewrite of the module's compile in the {@link BrowserModuleGraph}, the one its crawl read,
	 * so a first visit compiles each module once. It is returned only if that compile is still current when the
	 * rewrite is done, and only if the source is still allowed, at the real path and with the hash it compiled then,
	 * so a save the watcher has not reported yet, or a link retargeted to a file of the same content, is compiled first
	 * too. A compile error is reported on the same terms, so a failure of a source fixed meanwhile is not. Otherwise
	 * the module is served again, a bounded number of times with the event loop running in between. A source the
	 * server may not read, or that no longer exists, is `missing`. It has no effect of its own:
	 * {@link DevTransformServer.publish} applies them.
	 */
	private async materialize(
		sourcePath: string,
		variant: string | undefined,
		graphVersion: string,
	): Promise<ModuleOutcome> {
		const normalized = path.resolve(sourcePath);
		try {
			return await this.findOutcome(normalized, variant, graphVersion);
		} catch (error) {
			if (error instanceof VendorGraphUnsettledError) throw error;
			return { kind: 'failed', message: error instanceof Error ? error.message : String(error) };
		}
	}

	private async findOutcome(
		normalized: string,
		variant: string | undefined,
		graphVersion: string,
	): Promise<ModuleOutcome> {
		const key = browserModuleKey(normalized, variant);
		const isStylesheet = this.stylesheetKinds.isStylesheet(normalized);
		const ref = { path: normalized, variant };
		for (let round = 0; round < FRESHNESS_ROUNDS; round += 1) {
			const crawled = isStylesheet ? undefined : await this.ensureBrowserGraph([ref]);
			const module = crawled?.modules.get(key) ?? (await this.graph.get(ref));
			const file = this.access.authorize(normalized);
			if (file === undefined) return { kind: 'missing', message: this.unservedMessage(normalized) };
			const sourceHash = file.hash();
			if (sourceHash === undefined) return { kind: 'missing', message: this.missingModuleMessage(normalized) };
			const isCurrent = () => {
				const current = this.access.authorize(normalized);
				return (
					current !== undefined &&
					this.graph.isCurrent(module) &&
					current.realPath === module.realPath &&
					current.hash() === module.sourceHash &&
					(crawled === undefined || this.graph.isCurrentCrawl(crawled))
				);
			};
			if (module.sourceHash !== sourceHash || module.realPath !== file.realPath) {
				this.state.fileChanged(normalized);
			} else if (module.error !== undefined) {
				if (isCurrent()) return { kind: 'failed', message: module.error };
			} else if (module.compiled) {
				const result = isStylesheet
					? { code: module.compiled.code }
					: await this.rewrite(normalized, module, module.compiled, graphVersion);
				if (isCurrent()) return { kind: 'served', ...result, realPath: file.realPath };
			}
			await yieldToEventLoop();
		}
		throw new Error(`[dev-transform] ${normalized} kept changing while it was served`);
	}

	/**
	 * The version a URL of the module at `modulePath` names; see {@link ModuleVersionIndex}.
	 *
	 * @remarks
	 * A stylesheet is a leaf: an edit to one of its `@import` partials is reported as a change of the stylesheet, so
	 * the modules that import it get a new URL.
	 *
	 * A module whose compile fails keeps the version of the bytes it last compiled to, which are the ones it still
	 * serves; the graph holds it there, and so the modules of its import cycle, whose bytes name that version. A failed
	 * edit is not a new revision, so a URL never names a version its bytes do not belong to, and a tab that loaded the
	 * module imports the same URL again instead of a second instance of the old code. The fix compiles and moves the
	 * version on.
	 */
	private readonly moduleVersion = (modulePath: string, variant?: string): string | undefined => {
		const version = this.stylesheetKinds.isStylesheet(modulePath)
			? this.graph.stylesheetVersion(modulePath)
			: this.graph.moduleVersion({ path: modulePath, variant });
		return version === undefined ? undefined : String(version);
	};

	/**
	 * The rewrite of a compiled module, reused only while the versions its URLs name are the ones the graph gives now.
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
	): Promise<DevTransformBundleResult> {
		for (;;) {
			const previous = this.served.get(module);
			if (previous?.version !== graphVersion) break;
			const result = await previous.result;
			if (this.isServedCurrent(result)) return result;
			if (this.served.get(module) === previous) this.served.delete(module);
		}
		const rewriting = this.bundler.rewriteCompiledModule(sourcePath, compiled, graphVersion, this.moduleVersion);
		const served: ServedRewrite = { version: graphVersion, result: rewriting };
		this.served.set(module, served);
		rewriting.catch(() => {
			if (this.served.get(module) === served) this.served.delete(module);
		});
		return rewriting;
	}

	private isServedCurrent(result: DevTransformBundleResult): boolean {
		return (result.moduleVersions ?? []).every((use) => this.moduleVersion(use.path, use.variant) === use.version);
	}
}
