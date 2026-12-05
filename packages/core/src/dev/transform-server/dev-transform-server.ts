import { path } from '@ecopages/file-system/path';

import { fileSystem } from '@ecopages/file-system';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { isEcopagesEnvEnabled } from '../../env.ts';
import { appLogger } from '../../global/app-logger.ts';
import { startupTrace } from '../../diagnostics/startup-trace.ts';
import { DevTransformBundler, type CompiledDevModule } from './dev-transform-bundler.ts';
import { clearProjectModuleResolverCaches } from '../../plugins/tsconfig-import-resolver.ts';
import { collectImportSites } from './dev-transform-import-rewriter.ts';
import { parseModuleSource } from '../../cache/module-parse-cache.ts';
import { DevTransformVendorRegistry } from './dev-transform-vendor-registry.ts';
import { DevTransformInstallStamp } from './dev-transform-install-stamp.ts';
import { getStylesheetKinds, type StylesheetKinds } from '../../plugins/stylesheet-kinds.ts';
import { RESOLVED_ASSETS_DIR } from '../../constants.ts';
import { compileStylesheetModule } from '../../assets/asset-processing-service/processors/stylesheet/stylesheet-module.ts';
import { resolveWorkspacePackageWatchRoots } from '../../watchers/workspace-package-watch-roots.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { isPathInside } from '../../utils/path-containment.ts';
import { findWorkspaceRoot } from '../../utils/workspace-root.ts';
import { DevModuleAccess, realpathOrUndefined, type AuthorizedFile } from './dev-module-access.ts';
import { resolveDevTransformModuleSourcePath, resolveDevTransformModuleUrl } from './dev-transform-url.ts';
import {
	BrowserModuleGraph,
	browserModuleKey,
	keysOfModule,
	type BrowserGraphCrawl,
	type BrowserModule,
	type BrowserModuleRef,
} from './dev-browser-module-graph.ts';
import { DevState, FRESHNESS_ROUNDS, yieldToEventLoop } from './dev-state.ts';
import type { DevTransformBundleContributor, DevTransformBundleResult } from './types.ts';
import type { EcoBuildPlugin } from '../../build/contracts/build-types.ts';

/**
 * A request for a module the server cannot serve now, one that no longer exists or that it may not read, which answers
 * `404`.
 *
 * @remarks
 * Its message names the module by its path from the app root, since the response body reaches the browser.
 */
class UnservedModuleError extends Error {}

export type DevTransformServerOptions = {
	appConfig: EcoPagesAppConfig;
	contributors?: readonly DevTransformBundleContributor[];
	onModuleDependencies?: (modulePath: string, dependencies: string[]) => void;
	/** Called with the error message when a module fails to transpile, before the 500 response is returned. */
	onTransformError?: (message: string) => void;
	/** Called when a vendor graph rebuild changes or drops a file of the previous build, so connected pages can reload. */
	onVendorGraphChange?: () => void;
};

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
	 * stays current, so the next request rewrites again.
	 */
	private readonly served = new WeakMap<BrowserModule, Promise<DevTransformBundleResult>>();
	/**
	 * The module each source last compiled to, by cache key.
	 *
	 * @remarks
	 * A module whose compile fails keeps answering with it, so the importer still loads while the error shows in the
	 * page, and the next save that compiles replaces it. A module that never compiled answers `500`. The server only
	 * exists in `ecopages dev`, so it applies the rule of `keepsLastGoodOutput` without asking it. Each module keeps
	 * the real path it was compiled from, and answers only while the source still authorizes to that file, so a link
	 * moved to another file never answers with the module of the file it named before.
	 */
	private readonly lastCompiled = new Map<string, { code: string; realPath: string }>();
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
	 * A file of an installed package, one whose real path lies in a `node_modules` folder, is allowed only once
	 * registered, when it belongs to a package this process compiled (one whose folder `SourceKeys` recorded), as the
	 * view of an installed package does; the modules it imports are allowed as they are compiled
	 * ({@link DevModuleAccess.allowPackageFile}). No other file of the package is served. A linked package's file is
	 * judged as the app's own: served only when its real path lies in the workspace root.
	 */
	registerModule(sourcePath: string): string {
		const normalized = path.resolve(sourcePath);
		const existing = this.sourceToUrl.get(normalized);
		if (existing) {
			return existing;
		}

		const realFile = realpathOrUndefined(normalized);
		if (realFile !== undefined) {
			const compiledPackages = Object.values(requireAppRuntime(this.appConfig).sourceKeys.packageFolders());
			if (compiledPackages.some((folder) => isPathInside(realFile, folder)))
				this.access.allowPackageFile(realFile);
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
		const rewritten = await this.bundler.rewriteImports(code, importerPath);
		return rewritten.code;
	}

	/**
	 * Returns the URL a bare import of `specifier` from the module at `importerPath` is served at.
	 *
	 * @remarks
	 * It is the URL the import rewriter writes, so a script that links the package shares one module instance with
	 * the modules that import it.
	 */
	async resolveImportUrl(specifier: string, importerPath: string): Promise<string> {
		const source = `import ${JSON.stringify(specifier)};`;
		const { code } = await this.bundler.rewriteImports(source, importerPath);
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

	/** Error messages of modules whose last transpile failed, since the last {@link clearFailures}. */
	getFailureMessages(): string[] {
		return [...this.failedSources.values()];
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

		const vendorResponse = await this.vendorRegistry.tryHandleVendorRequest(
			url.pathname,
			request.headers.get('If-None-Match'),
		);
		if (vendorResponse) {
			return vendorResponse;
		}

		const sourcePath = this.urlToSource.get(url.pathname) ?? this.resolveSourcePathFromModuleUrl(url.pathname);
		if (!sourcePath) {
			return null;
		}
		const denied = this.deniedResponse(sourcePath);
		if (denied !== undefined) return denied;

		const variant = url.searchParams.get('eco-variant') ?? undefined;
		startupTrace.beginDevClientTransform();
		const startedAt = performance.now();
		try {
			const entry = await this.materialize(sourcePath, variant);
			this.failedSources.delete(path.resolve(sourcePath));
			if (isEcopagesEnvEnabled('ECOPAGES_STARTUP_TRACE')) {
				appLogger.debug(
					`[dev-transform] materialize path=${url.pathname} bytes=${entry.code.length} durationMs=${Math.round(performance.now() - startedAt)}`,
				);
			}
			return this.createJavaScriptResponse(entry.code);
		} catch (error) {
			if (error instanceof UnservedModuleError) {
				return this.missingModuleResponse(error.message);
			}
			const message = error instanceof Error ? error.message : String(error);
			this.failedSources.set(path.resolve(sourcePath), message);
			this.onTransformError?.(message);
			const lastGood = this.lastGoodModule(sourcePath, variant);
			if (lastGood !== undefined) {
				return this.createJavaScriptResponse(lastGood);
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

	/** The last module `sourcePath` compiled to, while it still authorizes to the file that module was compiled from. */
	private lastGoodModule(sourcePath: string, variant: string | undefined): string | undefined {
		const lastCompiled = this.lastCompiled.get(browserModuleKey(sourcePath, variant));
		if (lastCompiled === undefined || this.access.authorize(sourcePath)?.realPath !== lastCompiled.realPath) {
			return undefined;
		}
		return lastCompiled.code;
	}

	private resolveSourcePathFromModuleUrl(moduleUrl: string): string | undefined {
		const discoveredSourcePath = resolveDevTransformModuleSourcePath(this.access, moduleUrl, this.stylesheetKinds);
		if (!discoveredSourcePath) {
			return undefined;
		}

		this.registerModule(discoveredSourcePath);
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
	 * Serves a module once the vendor graph holds every package of its closure.
	 *
	 * @remarks
	 * The response is the rewrite of the module's compile in the {@link BrowserModuleGraph}, the one its crawl read,
	 * so a first visit compiles each module once. It is sent only if that compile is still current when the rewrite
	 * is done, and only if the source is still allowed, at the real path and with the hash it compiled then, so a save
	 * the watcher has not reported yet, or a link retargeted to a file of the same content, is compiled first too. A compile error is reported on the same terms, so a failure of a source fixed meanwhile is
	 * not. Otherwise the module is served again, a bounded number of times with the event loop running
	 * in between. A module whose source no longer exists answers `404`.
	 */
	private async materialize(sourcePath: string, variant?: string): Promise<{ code: string }> {
		const normalized = path.resolve(sourcePath);
		const key = browserModuleKey(normalized, variant);
		const isStylesheet = this.stylesheetKinds.isStylesheet(normalized);
		const ref = { path: normalized, variant };
		for (let round = 0; round < FRESHNESS_ROUNDS; round += 1) {
			const module = isStylesheet
				? await this.graph.get(ref)
				: ((await this.ensureBrowserGraph([ref])).modules.get(key) ?? (await this.graph.get(ref)));
			const file = this.access.authorize(normalized);
			if (file === undefined) throw new UnservedModuleError(this.unservedMessage(normalized));
			const sourceHash = file.hash();
			if (sourceHash === undefined) {
				throw new UnservedModuleError(this.missingModuleMessage(normalized));
			}
			const isCurrent = () => {
				const current = this.access.authorize(normalized);
				return (
					current !== undefined &&
					this.graph.isCurrent(module) &&
					current.realPath === module.realPath &&
					current.hash() === module.sourceHash
				);
			};
			if (module.sourceHash !== sourceHash || module.realPath !== file.realPath) {
				this.state.fileChanged(normalized);
			} else if (module.error !== undefined) {
				if (isCurrent()) throw new Error(module.error);
			} else if (module.compiled) {
				const result = isStylesheet
					? { code: module.compiled.code }
					: await this.rewrite(normalized, module, module.compiled);
				if (isCurrent()) {
					if (result.dependencies) this.onModuleDependencies?.(normalized, result.dependencies);
					this.lastCompiled.set(key, { code: result.code, realPath: file.realPath });
					return result;
				}
			}
			await yieldToEventLoop();
		}
		throw new Error(`[dev-transform] ${normalized} kept changing while it was served`);
	}

	private rewrite(
		sourcePath: string,
		module: BrowserModule,
		compiled: CompiledDevModule,
	): Promise<DevTransformBundleResult> {
		let served = this.served.get(module);
		if (!served) {
			const rewriting = this.bundler.rewriteCompiledModule(sourcePath, compiled);
			served = rewriting;
			this.served.set(module, rewriting);
			rewriting.catch(() => {
				if (this.served.get(module) === rewriting) this.served.delete(module);
			});
		}
		return served;
	}
}
