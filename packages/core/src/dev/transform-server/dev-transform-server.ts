import { path } from '@ecopages/file-system/path';

import { fileSystem } from '@ecopages/file-system';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { isEcopagesEnvEnabled } from '../../environment.ts';
import { appLogger } from '../../global/app-logger.ts';
import { startupTrace } from '../../diagnostics/startup-trace.ts';
import { DevTransformBundler, type CompiledDevModule } from './dev-transform-bundler.ts';
import {
	readBrowserImports,
	type BrowserImports,
	versionedDevTransformModuleUrl,
} from './dev-transform-import-rewriter.ts';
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
import { DEV_BUILD_URL_PARAM } from '../../hmr/dev-recovery-events.ts';
import { GRAPH_VERSION_PARAM, MODULE_VERSION_PARAM, withGraphVersion } from '../../hmr/hmr-asset-paths.ts';
import { compileStylesheetModule } from '../../assets/asset-processing-service/processors/stylesheet/stylesheet-module.ts';
import { resolveWorkspacePackageWatchRoots } from '../../watchers/workspace-package-watch-roots.ts';
import { findWorkspaceRoot } from '../../utils/workspace-root.ts';
import { DevModuleAccess, type AuthorizedFile } from './dev-module-access.ts';
import { resolveDevTransformModuleSourcePath, resolveDevTransformModuleUrl } from './dev-transform-url.ts';
import {
	BrowserModuleGraph,
	browserModuleKey,
	type BrowserGraphCrawl,
	type BrowserModuleRef,
} from './dev-browser-module-graph.ts';
import { DevState, FRESHNESS_ROUNDS, yieldToEventLoop } from './dev-state.ts';
import type { DevTransformBundleContributor, DevTransformBundleResult } from './types.ts';
import type { EcoBuildPlugin } from '../../build/contracts/build-types.ts';
import type { VendorSnapshot } from '../../types/dev-transform-types.ts';

export type DevTransformServerOptions = {
	appConfig: EcoPagesAppConfig;
	contributors?: readonly DevTransformBundleContributor[];
	/** Called for a served module with the files it depends on; `readSince` is that of `BrowserModule.readSince`. */
	onModuleDependencies?: (modulePath: string, dependencies: string[], readSince: number) => void;
	/** Called with the files a compile inlined or watched, as soon as it is crawled; see `BrowserModuleGraph`. */
	onInlinedInputs?: (files: readonly string[], readSince: number) => void;
	/** Called with the error message when a requested module or package fails, before the response is returned. */
	onTransformError?: (message: string) => void;
	/** Called when a vendor graph rebuild changes or drops a file of the previous build, so connected pages can reload. */
	onVendorGraphChange?: () => void;
	/** The clock of the vendor registry's retry cooldown; a test moves it past the cooldown. */
	now?: () => number;
};

/**
 * What a module request found, before any effect of answering it: the module and the files its compile read, with the
 * error of its source when that is its last good code, an error with no code to serve, or a source that no longer exists.
 */
type ModuleOutcome =
	| { kind: 'served'; code: string; dependencies?: string[]; readSince: number; error?: string }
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
	private readonly onModuleDependencies?: DevTransformServerOptions['onModuleDependencies'];
	private readonly onTransformError?: (message: string) => void;
	private readonly failedSources = new Map<string, string>();
	private readonly urlToSource = new Map<string, string>();
	private readonly sourceToUrl = new Map<string, string>();
	private readonly state = new DevState();
	/**
	 * The served form of each module, under the imports it was written from, so it goes with the read that found them.
	 *
	 * @remarks
	 * A rewrite that rejected is not kept: it fails on a vendor build, whose failure can pass while the compile
	 * stays current, so the next request rewrites again. The URLs of a rewrite name the vendor graph version it was
	 * written for, so a module is rewritten again when the graph moves to a new version, or when an imported module's
	 * version moved; see {@link DevTransformServer.rewrite}.
	 */
	private readonly served = new WeakMap<BrowserImports, ServedRewrite>();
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
			rootDir: this.appConfig.rootDir,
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
			packageError: (source) => this.vendorRegistry.getSourceFailure(source),
			onInlinedInputs: options.onInlinedInputs,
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
				`[dev-transform] The browser graph crawl could not compile ${crawl.unreadable.length} module(s); a page that loads one shows the error:\n${crawl.unreadable.map(({ key, error }) => `${key}: ${error}`).join('\n')}`,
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
	 * What an HMR `update` of the module a dev-transform `url` names carries: its URL, and whether to send it to pages
	 * that know the state of generation `since`.
	 *
	 * @remarks
	 * The module's closure is crawled first, so the version the URL names comes from the module's edges as they are now
	 * and not from the last time something read them: an edit can add an import, which can close a cycle, and the
	 * importers would import the module at another version. The same crawl says whether the update gives a page anything;
	 * see {@link BrowserModuleGraph.carriesUpdate}. A URL that is not a module of the server is sent as it is.
	 */
	async resolveUpdate(
		url: string,
		since: number = this.announcedGeneration,
	): Promise<{ moduleUrl?: string; carriesUpdate: boolean }> {
		const parsed = URL.parse(url, 'http://localhost');
		if (parsed === null) return { carriesUpdate: true };
		const sourcePath =
			this.urlToSource.get(parsed.pathname) ?? this.resolveSourcePathFromModuleUrl(parsed.pathname);
		if (!sourcePath || this.stylesheetKinds.isStylesheet(sourcePath)) {
			return { moduleUrl: this.getModuleUrl(url), carriesUpdate: true };
		}
		const crawl = await this.ensureBrowserGraph([
			{ path: path.resolve(sourcePath), variant: parsed.searchParams.get('eco-variant') ?? undefined },
		]);
		return { moduleUrl: this.getModuleUrl(url), carriesUpdate: this.graph.carriesUpdate(crawl, since) };
	}

	/** The generation of the change the connected pages were last told about; see {@link DevState.announcedGeneration}. */
	get announcedGeneration(): number {
		return this.state.announcedGeneration;
	}

	/** Records that the connected pages were told about every change so far. */
	announceChanges(): void {
		this.state.announceChanges();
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

	/**
	 * The errors of the module and vendor requests since the last {@link clearFailures}, and those of every module in
	 * the browser graphs of `entries`, whether a browser requested it or not.
	 */
	getFailureMessages(entries: Iterable<string> = []): string[] {
		return [...new Set([...this.failedSources.values(), ...this.graph.errorsReachedFrom([...entries])])];
	}

	/** Reads again the broken modules of `entries` that changed; see {@link BrowserModuleGraph.refreshErrors}. */
	async refreshErrors(entries: Iterable<string>): Promise<void> {
		await this.graph.refreshErrors([...entries]);
	}

	/** Whether a broken module of `entries` changed since it was read, so its error may no longer stand. */
	hasUnreadErrors(entries: Iterable<string>): boolean {
		return this.graph.unreadErrors([...entries]).length > 0;
	}

	/**
	 * Forgets the failures of requests.
	 *
	 * @remarks
	 * A failure is recorded under the requested module, but its cause can be another file, or the module can
	 * be removed. The HMR manager therefore clears every one on each file change. The browser graph keeps the error of
	 * a module that still fails, and any other failure is recorded again on its next request.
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
	 * resolves to. A file that no longer exists is also forgotten: its compiles are dropped, the last good one included,
	 * so a renamed or regenerated module does not keep the outputs of its retired path for the rest of the session.
	 */
	invalidateSource(sourcePath: string): void {
		this.state.fileChanged(sourcePath);
		clearProjectModuleResolverCaches();
		if (fileSystem.exists(sourcePath)) return;
		this.graph.evict(sourcePath);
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
		this.graph.clear();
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
			const compared = url.searchParams.get(DEV_BUILD_URL_PARAM);
			if (compared !== null && this.isOutdatedUrl(compared, url)) {
				return createOutdatedModuleResponse(this.currentModuleUrl(compared));
			}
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
	 * Serves the module at `sourcePath` as of the vendor graph `version` the request was taken at.
	 *
	 * @remarks
	 * The request is one snapshot: what it answers, a module, a failure, a missing source, is decided from the state
	 * of `version`, and nothing is published unless the graph is still at it afterwards. The outcome is computed
	 * first and its effects, the recorded failure and the module dependencies, happen only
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

	/** Whether a dev module or vendor URL names a graph or module version other than the current one. */
	private isOutdatedUrl(compared: string, base: URL): boolean {
		const url = URL.parse(compared, base);
		if (url === null) return false;
		const graph = url.searchParams.get(GRAPH_VERSION_PARAM);
		if (graph !== null && graph !== this.vendorRegistry.graphVersion) return true;
		const sourcePath = this.urlToSource.get(url.pathname);
		const variant = url.searchParams.get('eco-variant') ?? undefined;
		return sourcePath !== undefined && this.namesOutdatedModuleVersion(url, sourcePath, variant);
	}

	/** The URL the module of `outdated` has now in the vendor graph of `outdated`, or `undefined` when that graph moved. */
	private currentModuleUrl(outdated: string): string | undefined {
		const graph = URL.parse(outdated, 'http://localhost')?.searchParams.get(GRAPH_VERSION_PARAM);
		if (graph !== this.vendorRegistry.graphVersion) return undefined;
		const url = this.getModuleUrl(outdated);
		return url && withGraphVersion(url, graph);
	}

	/**
	 * Whether the URL asks for a version of the module other than the one it has now.
	 *
	 * @remarks
	 * A URL names one module state, and the browser keeps one instance per URL. Bytes are written for the module's
	 * current version, so serving them at an earlier one would let a module of a cycle evaluate under two URLs:
	 * the held request imports the current version of its importers, and they import it at the current one. The
	 * request is refused instead, after everything it awaited and before any effect, whatever it found. A failed edit
	 * moves the version too, so a page rendered before it reloads once and then runs the last good code. A module
	 * the index holds no version for, such as one that is gone, names none to compare.
	 */
	private namesOutdatedModuleVersion(url: URL, sourcePath: string, variant: string | undefined): boolean {
		const requested = url.searchParams.get(MODULE_VERSION_PARAM);
		if (requested === null) return false;
		const current = this.moduleVersion(sourcePath, variant);
		return current !== undefined && current !== requested;
	}

	/** Applies the effects of `outcome` and builds its response; the caller has checked the snapshot is current. */
	private publish(
		outcome: ModuleOutcome,
		request: { sourcePath: string; pathname: string; startedAt: number },
	): Response {
		if (outcome.kind === 'missing') return this.missingModuleResponse(outcome.message);
		const source = path.resolve(request.sourcePath);
		if (outcome.kind === 'failed') {
			this.recordFailure(source, outcome.message);
			return new Response(outcome.message, {
				status: 500,
				headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store, must-revalidate' },
			});
		}
		if (outcome.error === undefined) this.failedSources.delete(source);
		else this.recordFailure(source, outcome.error);
		if (outcome.dependencies) this.onModuleDependencies?.(source, outcome.dependencies, outcome.readSince);
		if (isEcopagesEnvEnabled('ECOPAGES_STARTUP_TRACE')) {
			appLogger.debug(
				`[dev-transform] materialize path=${request.pathname} bytes=${outcome.code.length} durationMs=${Math.round(performance.now() - request.startedAt)}`,
			);
		}
		return this.createJavaScriptResponse(outcome.code);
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
	 * too. The error of a module, whether it is served its last good code or has none, is reported on the same terms, so a
	 * failure of a source fixed meanwhile is not. When any of that changed, the module is served again, a bounded number of times with the event loop running in between. A source the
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
		this.vendorRegistry.releaseDueFailures(this.graph.knownEntrySources(ref));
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
				if (this.graph.isCurrent(module)) this.state.fileNoticed(normalized);
			} else if (module.compiled) {
				const result =
					module.imports === undefined
						? { code: module.compiled.code }
						: await this.rewrite(normalized, module.compiled, module.imports, graphVersion);
				if (isCurrent()) return { kind: 'served', ...result, readSince: module.readSince, error: module.error };
			} else if (module.error !== undefined && isCurrent()) {
				return { kind: 'failed', message: module.error };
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
		compiled: CompiledDevModule,
		imports: BrowserImports,
		graphVersion: string,
	): Promise<DevTransformBundleResult> {
		for (;;) {
			const previous = this.served.get(imports);
			if (previous?.version !== graphVersion) break;
			const result = await previous.result;
			if (this.isServedCurrent(result)) return result;
			if (this.served.get(imports) === previous) this.served.delete(imports);
		}
		const rewriting = this.bundler.rewriteCompiledModule(
			sourcePath,
			compiled,
			graphVersion,
			this.moduleVersion,
			imports,
		);
		const served: ServedRewrite = { version: graphVersion, result: rewriting };
		this.served.set(imports, served);
		rewriting.catch(() => {
			if (this.served.get(imports) === served) this.served.delete(imports);
		});
		return rewriting;
	}

	private isServedCurrent(result: DevTransformBundleResult): boolean {
		return (result.moduleVersions ?? []).every((use) => this.moduleVersion(use.path, use.variant) === use.version);
	}
}
