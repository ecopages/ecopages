import { stripModuleUrlQuery } from '../../../hmr/hmr-asset-paths.ts';
import { path } from '@ecopages/file-system/path';
import { injectDevClientRuntimes, StaleDocumentError, type DevRuntimes } from '../../../hmr/dev-client-runtime.ts';
import { isDevToolbarEnabled } from '../../../dev-toolbar/dev-toolbar-config.ts';
import { buildDevToolbarManifestContribution } from '../../../dev-toolbar/dev-toolbar-manifest.ts';
import { serveDevDocument } from './hmr-html-response.ts';
import { resolveConfiguredDevToolbarClient } from '../../../dev-toolbar/dev-toolbar-package.ts';
import { isRegisteredDevTransformEntrypoint } from '../../../hmr/hmr-entrypoint-output.ts';
import { VendorGraphUnsettledError } from '../../../dev/transform-server/dev-transform-vendor-registry.ts';
import type {
	DefaultHmrContext,
	EcoPagesAppConfig,
	IHmrManager,
	IClientBridge,
} from '../../../config/internal-types.ts';
import { nextHmrBatch } from './hmr-batch.ts';
import { cssUpdateEvent } from './client-bridge.ts';
import { getDevelopmentStylesheetService } from '../../../dev/stylesheets/development-stylesheet.service.ts';
import { clearFailedCustomElementScriptPreloads } from '../../../route-renderer/orchestration/custom-element-scripts/custom-element-script-preload-invalidation.ts';
import { fileSystem } from '@ecopages/file-system';
import { HmrStrategyType, type HmrAction, type HmrStrategy } from '../../../hmr/hmr-strategy.ts';
import { DefaultHmrStrategy } from '../../../hmr/strategies/default-hmr-strategy.ts';
import { TemplateSourceHmrStrategy } from '../../../hmr/strategies/template-source-hmr-strategy.ts';
import { JsHmrStrategy } from '../../../hmr/strategies/js-hmr-strategy.ts';
import { ServerRenderedTemplateHmrStrategy } from '../../../hmr/strategies/server-rendered-template-hmr-strategy.ts';
import {
	getDevelopmentInvalidationService,
	type DevelopmentInvalidationService,
} from '../../../dev/invalidation/development-invalidation.service.ts';
import { appLogger } from '../../../global/app-logger.ts';
import type {
	ClientBridgeEvent,
	ConnectingPage,
	DevToolbarContribution,
	DevToolbarRouteInput,
	HmrFileChangeOptions,
	RegisteredScriptEntrypointChangeHandler,
	ResolvedHmrEntrypoint,
} from '../../../types/contracts.ts';
import { DevTransformEntrypointRegistry } from './dev-transform-entrypoint-registry.ts';
import { requireAppRuntime, requireBuildRuntime } from '../../../utils/app-runtime.ts';
import { clearAppPageCache } from '../../../page-cache/page-cache-service.ts';
import { DevTransformServer } from '../../../dev/transform-server/dev-transform-server.ts';
import { getStylesheetKinds, type StylesheetKinds } from '../../../plugins/stylesheet-kinds.ts';
import type { DevTransformBundleContributor } from '../../../dev/transform-server/types.ts';
import type { BuildInputDependencyIndex } from '../../../build/cache/build-input-dependency-index.ts';

type EntrypointDependencyGraph = ReturnType<DefaultHmrContext['getEntrypointDependencyGraph']>;

/** The HMR client, which the page loads from the browser-first vendor graph. */
const HMR_CLIENT_SPECIFIER = '@ecopages/core/hmr/client/hmr-runtime';

type HmrManagerParams = {
	appConfig: EcoPagesAppConfig;
	bridge: IClientBridge;
	/** The clock of the vendor registry's retry cooldown; a test moves it past the cooldown. */
	now?: () => number;
};

/** Whether a page that never gets `event` shows something older than the source; an outdated build has a version. */
function changesPage({ type, reason }: ClientBridgeEvent): boolean {
	return type !== 'error' && type !== 'errors-changed' && reason === undefined;
}

export class HmrManager implements IHmrManager {
	public readonly appConfig: EcoPagesAppConfig;
	protected readonly bridge: IClientBridge;
	/**
	 * The bridge Processors and the watcher send through, which relays every event through {@link broadcast} so an
	 * `update` of a dev-transform module leaves with the URL its importers import it at, whoever sends it, and sends
	 * the unresolved build errors after it, since the client clears the ones it shows on every event but an `error`.
	 */
	readonly clientBridge: IClientBridge;
	protected enabled = false;
	protected strategies: HmrStrategy[] = [];
	/**
	 * @remarks
	 * Kept out of `strategies` because it matches every path: it reloads the page when no other strategy claims
	 * the change.
	 */
	private readonly fallbackStrategy = new DefaultHmrStrategy();
	private readonly scriptEntrypointChangeHandlers: RegisteredScriptEntrypointChangeHandler[] = [];
	private readonly registeredScriptReloadRequired = new Set<string>();
	/**
	 * Error messages of changed files whose strategy or script-change handler threw, by file path.
	 *
	 * @remarks
	 * An entry stays until that file processes without error, because nothing records it again on a later
	 * request the way a dev-transform failure is.
	 */
	private readonly fileChangeErrors = new Map<string, string>();
	/** Build errors found while answering a request, by the file that failed, until the next file change. */
	private readonly requestBuildErrors = new Map<string, string>();
	/** Errors sent through {@link broadcast}, which no file of the graph owns, until the next file change. */
	private readonly reportedErrors = new Set<string>();
	/** The errors sent since the last event that clears the ones a page shows; see {@link send}. */
	private readonly shownErrors = new Set<string>();
	protected readonly entrypointRegistry: DevTransformEntrypointRegistry;
	protected readonly invalidationService: DevelopmentInvalidationService;
	private readonly buildInputIndex: BuildInputDependencyIndex;
	private readonly entrypointDependencyGraph: EntrypointDependencyGraph = {
		getDependencyEntrypoints: (filePath) => new Set(this.buildInputIndex.resolveKeys('entrypoint', filePath)),
	};
	/**
	 * The URLs of the HMR client and the Dev Toolbar entries with the vendor graph version they were written for.
	 * A URL names the version, so it is written again when the graph moves.
	 */
	private hmrClientUrl: string | undefined;
	private devToolbarUrl: string | undefined;
	private loggedDevToolbarFailure: string | undefined;
	/**
	 * The message of the last failed build of the HMR client, until a build succeeds.
	 *
	 * @remarks
	 * A change that clears the other request build errors leaves it, because only a build of the client resolves it.
	 */
	private hmrClientFailure: string | undefined;
	/** The events that wait for a module URL, in order; see {@link broadcast}. */
	private broadcastTail: Promise<void> = Promise.resolve();
	private pendingBroadcasts = 0;
	private latestChange = 0;
	/** The change of an update that was not sent, which the next event sent carries; see {@link broadcast}. */
	private unsentChange?: number;
	protected readonly devTransformServer: DevTransformServer;
	private stylesheetKinds?: StylesheetKinds;

	constructor({ appConfig, bridge, now }: HmrManagerParams) {
		this.appConfig = appConfig;
		this.bridge = bridge;
		this.clientBridge = {
			broadcast: (event) => {
				this.broadcast(event);
				if (event.type !== 'error') this.sendUnresolvedErrors(event.batch);
			},
			reload: () => {
				this.broadcast({ type: 'reload' });
				this.sendUnresolvedErrors();
			},
			cssUpdate: (sourceFile) => {
				const { srcDir, distDir } = appConfig.absolutePaths;
				const event = cssUpdateEvent({ srcDir, distDir, basePath: appConfig.basePath }, sourceFile);
				if (event === undefined) return;
				this.broadcast(event);
				this.sendUnresolvedErrors();
			},
			update: (modulePath) => {
				const batch = nextHmrBatch();
				this.broadcast({ type: 'update', path: modulePath, timestamp: Date.now(), batch });
				this.sendUnresolvedErrors(batch);
			},
			error: (message) => this.broadcast({ type: 'error', message }),
			get subscriberCount() {
				return bridge.subscriberCount;
			},
		};
		this.entrypointRegistry = new DevTransformEntrypointRegistry();
		this.invalidationService = getDevelopmentInvalidationService(appConfig);
		const build = requireBuildRuntime(appConfig);
		build.hmr = this;
		this.buildInputIndex = build.buildInputIndex;
		this.devTransformServer = new DevTransformServer({
			appConfig: this.appConfig,
			onModuleDependencies: (modulePath, dependencies) => {
				const entrypointPath = path.resolve(modulePath);
				this.buildInputIndex.register({ consumer: 'entrypoint', key: entrypointPath }, [
					entrypointPath,
					...dependencies,
				]);
			},
			onInlinedInputs: (files, readSince) => {
				for (const file of files) this.buildInputIndex.recordWatchPath(file, readSince);
			},
			onTransformError: (message) => this.sendError(message),
			onVendorGraphChange: () => this.handleVendorGraphChange(),
			now,
		});
		this.initializeStrategies();
	}

	protected shouldJsStrategyProcessEntrypoint(entrypointPath: string): boolean {
		return !this.strategies.some((strategy) => {
			if (strategy.type !== HmrStrategyType.INTEGRATION || strategy.priority <= HmrStrategyType.SCRIPT) {
				return false;
			}

			try {
				return strategy.matches(entrypointPath);
			} catch (error) {
				appLogger.error(error);
				return false;
			}
		});
	}

	registerDevTransformContributor(contributor: DevTransformBundleContributor): void {
		this.devTransformServer.addContributor(contributor);
	}

	protected initializeStrategies(): void {
		const jsContext = {
			getWatchedFiles: () => this.entrypointRegistry.getWatchedOutputUrls(),
			getRegisteredEntrypoints: () => this.entrypointRegistry.getRegisteredEntrypoints(),
			getSrcDir: () => this.appConfig.absolutePaths.srcDir,
			getTemplateExtensions: () => this.appConfig.templatesExt,
			isStylesheet: (filePath: string) =>
				(this.stylesheetKinds ??= getStylesheetKinds(this.appConfig)).isStylesheet(filePath),
			getEntrypointDependencyGraph: () => this.entrypointDependencyGraph,
			shouldProcessEntrypoint: (entrypointPath: string) => this.shouldJsStrategyProcessEntrypoint(entrypointPath),
			consumeRegisteredScriptReloadRequired: (sourcePath: string) =>
				this.consumeRegisteredScriptReloadRequired(sourcePath),
		};

		this.strategies = [
			new JsHmrStrategy(jsContext),
			new ServerRenderedTemplateHmrStrategy(this.invalidationService),
			new TemplateSourceHmrStrategy(this.invalidationService, jsContext),
		];
	}

	public registerStrategy(strategy: HmrStrategy): void {
		this.strategies.push(strategy);
	}

	public onScriptEntrypointChanged(handler: RegisteredScriptEntrypointChangeHandler): void {
		if (!this.scriptEntrypointChangeHandlers.includes(handler)) {
			this.scriptEntrypointChangeHandlers.push(handler);
		}
	}

	/**
	 * @remarks
	 * The URLs of a rendered page name the graph version it was rendered at, and the server refuses a request of
	 * another version, so a cached page would load nothing. The page cache of a development server that enables it is
	 * emptied, and every connected page reloads.
	 */
	private handleVendorGraphChange(): void {
		clearAppPageCache(this.appConfig).catch((error: unknown) => {
			appLogger.debug(`[HMR] Could not clear the page cache after the vendor graph moved: ${String(error)}`);
		});
		this.broadcast({ type: 'reload', reason: 'outdated-build' });
		this.retryFailedRuntime();
	}

	public setEnabled(enabled: boolean): void {
		this.enabled = enabled;
	}

	public isEnabled(): boolean {
		return this.enabled;
	}

	/**
	 * Builds the HMR client and the Dev Toolbar, and resolves `false` when either is not ready.
	 *
	 * @remarks
	 * The HMR client is a browser-first vendor entry. The Dev Toolbar is a module-first entry whose core imports
	 * point at that same graph, so both clients share the Browser Runtimes of the Page. A failed build is a build
	 * error and never rejects: the dev server starts, and the build runs again; see {@link ensureHmrClientUrl}.
	 */
	public async ensureRuntimeReady(): Promise<boolean> {
		const ready = await Promise.all([
			this.ensureHmrClientUrl().catch(() => false),
			this.ensureDevToolbarUrl().catch(() => false),
		]);
		return ready.every(Boolean);
	}

	/**
	 * Resolves the URL of the HMR client, and throws with the cause when it does not build.
	 *
	 * @remarks
	 * A failure leaves HMR enabled, because turning HMR off would send each script to its own bundle, and every
	 * bundle would inline its own copy of core, splitting the navigation coordinator and the Browser Runtime state
	 * of the page. It is a build error instead: it is logged once, replayed to every browser that connects, and
	 * answers each HTML response with an error document that names the cause, which is not cached. The next HTML
	 * request after the vendor registry's retry cooldown, and the next change, install or vendor commit, builds the
	 * client again, and the first success clears the error and reloads the connected pages. The dev server never
	 * needs a restart. A resolution that resets kept from settling is no failure of the client: the document is stale,
	 * and it throws a {@link StaleDocumentError}.
	 */
	private async ensureHmrClientUrl(): Promise<boolean> {
		if (this.hmrClientUrl !== undefined && this.isHeldVendorUrl(this.hmrClientUrl)) {
			return true;
		}

		try {
			this.hmrClientUrl = await this.devTransformServer.resolveImportUrl(
				HMR_CLIENT_SPECIFIER,
				path.fromFileUrl(import.meta.url),
			);
			if (this.hmrClientFailure !== undefined) {
				this.hmrClientFailure = undefined;
				this.broadcast({ type: 'reload' });
			}
			return true;
		} catch (error) {
			this.hmrClientUrl = undefined;
			if (error instanceof VendorGraphUnsettledError) throw new StaleDocumentError(error.message);
			const message = `Failed to build the HMR client: ${error instanceof Error ? error.message : String(error)}`;
			if (this.hmrClientFailure !== message) {
				this.hmrClientFailure = message;
				appLogger.error(`[HMR] ${message}`);
				this.sendError(message);
			}
			throw new Error(message, { cause: error });
		}
	}

	/** Builds the HMR client again after a change, an install or a vendor commit, while its last build failed. */
	private retryFailedRuntime(): void {
		if (this.hmrClientFailure === undefined) return;
		void this.ensureRuntimeReady();
	}

	/**
	 * @remarks
	 * As for the HMR client, a resolution that resets kept from settling throws a {@link StaleDocumentError} and is not
	 * logged as a failure of the toolbar.
	 */
	private async ensureDevToolbarUrl(): Promise<boolean> {
		if (!isDevToolbarEnabled(this.appConfig, { watch: this.enabled })) return true;
		if (this.isDevToolbarUrlCurrent()) return true;
		const client = resolveConfiguredDevToolbarClient(this.appConfig);
		if (!client) return true;
		try {
			this.devToolbarUrl = await this.devTransformServer.resolveImportUrl(
				client.specifier,
				path.join(client.resolveFrom, 'package.json'),
			);
			this.loggedDevToolbarFailure = undefined;
			return true;
		} catch (error) {
			this.devToolbarUrl = undefined;
			if (error instanceof VendorGraphUnsettledError) throw new StaleDocumentError(error.message);
			const message = error instanceof Error ? error.message : String(error);
			if (this.loggedDevToolbarFailure !== message) {
				this.loggedDevToolbarFailure = message;
				appLogger.error('[DevToolbar] Could not bundle the Dev Toolbar:', error);
			}
			return false;
		}
	}

	/** Whether `url` is the URL of a vendor entry the registry holds now. */
	private isHeldVendorUrl(url: string): boolean {
		return this.devTransformServer.isVendorOutputUrl(stripModuleUrlQuery(url));
	}

	/** Whether the toolbar URL still names the toolbar's entry. */
	private isDevToolbarUrlCurrent(): boolean {
		return (
			this.devToolbarUrl !== undefined &&
			stripModuleUrlQuery(this.devToolbarUrl) === this.devTransformServer.getToolbarVendorUrl()
		);
	}

	/**
	 * The Dev Toolbar URL while its entry is in the latest vendor build.
	 *
	 * @remarks
	 * A toolbar that built at startup can fail in a later build, for example when an app entry reaches another copy
	 * of a package the toolbar holds. The check reads the registry each time, so no page loads a script that
	 * answers `500`, and the failure is logged once. The toolbar's failure never reaches the page as a build error,
	 * because the app itself builds. An install that moves the toolbar's entry changes its URL, so a URL that no
	 * longer names the toolbar entry is not injected until {@link ensureRuntimeReady} resolves the new one.
	 */
	private getInjectableDevToolbarUrl(): string | undefined {
		if (this.devToolbarUrl === undefined || !this.isDevToolbarUrlCurrent()) return undefined;
		const failure = this.devTransformServer.getVendorFailure(stripModuleUrlQuery(this.devToolbarUrl));
		if (!failure) {
			this.loggedDevToolbarFailure = undefined;
			return this.devToolbarUrl;
		}
		if (this.loggedDevToolbarFailure !== failure.message) {
			this.loggedDevToolbarFailure = failure.message;
			appLogger.error('[DevToolbar] The Dev Toolbar is off:', failure);
		}
		return undefined;
	}

	public getDevToolbarContribution(input: DevToolbarRouteInput): DevToolbarContribution | undefined {
		return buildDevToolbarManifestContribution(this.appConfig, { watch: this.enabled }, input);
	}

	public serveDevDocument(request: Request, response: Response, change: number): Promise<Response> {
		return serveDevDocument(
			request,
			response,
			(document) => this.injectDevClientRuntimes(document, change),
			this.hasConfiguredPolicy(),
		);
	}

	/** Whether the app configures a Content Security Policy header, enforced or report-only. */
	private hasConfiguredPolicy(): boolean {
		return (this.appConfig.headers ?? []).some((rule) =>
			Object.keys(rule.headers).some((name) => name.toLowerCase().startsWith('content-security-policy')),
		);
	}

	/**
	 * Loads the HMR client and the runtimes that built successfully from an HTML response, and leaves it alone while
	 * HMR is off.
	 */
	public async injectDevClientRuntimes(response: Response, change: number): Promise<Response> {
		if (!this.enabled) {
			return response;
		}

		return injectDevClientRuntimes(response, {
			resolveRuntimes: () => this.resolveRuntimes(),
			change,
			hasConfiguredPolicy: this.hasConfiguredPolicy(),
			isCurrentSnapshot: (snapshot) => this.devTransformServer.isCurrentVendorSnapshot(snapshot),
			isVendorOutput: (pathname) => this.devTransformServer.isVendorOutputUrl(pathname),
			isRetiredVendorOutput: (pathname) => this.devTransformServer.isRetiredVendorEntryUrl(pathname),
			moduleUrl: (url) => this.devTransformServer.getModuleUrl(url),
		});
	}

	/**
	 * The runtimes of a document and the state of the vendor graph they are held at, as one snapshot.
	 *
	 * @remarks
	 * Resolving a runtime can wait for a vendor build, and a build, an install or a setup can move the graph while it
	 * does. The snapshot is therefore taken after the runtimes are resolved, in the same step as the check that each
	 * URL is an entry the registry holds, so it names a state of the graph that holds them. A document made from it is
	 * refused by the injector if the graph moves again before the document is stamped; and a runtime an install
	 * retired before the snapshot is refused here with a {@link StaleDocumentError}. Nothing is resolved again to catch
	 * up: the page recovers once the graph has settled.
	 */
	private async resolveRuntimes(): Promise<DevRuntimes | undefined> {
		if (!(await this.ensureHmrClientUrl())) return undefined;
		if (!this.isDevToolbarUrlCurrent()) await this.ensureDevToolbarUrl();
		const snapshot = this.devTransformServer.getVendorSnapshot();
		if (this.hmrClientUrl === undefined || !this.isHeldVendorUrl(this.hmrClientUrl)) {
			throw new StaleDocumentError('The HMR client moved while its runtimes were resolved.');
		}
		const urls = [this.hmrClientUrl, this.getInjectableDevToolbarUrl()].filter((url) => url !== undefined);
		return { snapshot, urls };
	}

	/**
	 * @remarks
	 * An `update` of a dev-transform module, and each update in its `fallback`, leaves with the URL the importers of
	 * the module import it at, so the browser evaluates the new module once. That URL is read after the module's
	 * closure is crawled again, so it names the version the module has now and not the one its old edges gave. Every
	 * event of the client bridge, a `reload` and an `error` as well, leaves through the same queue, so an event that
	 * waits for the crawl keeps its place: later events leave after it, in the order they were sent, and an event
	 * with nothing to wait for leaves at once while nothing waits.
	 *
	 * An `update` that gives a page nothing, because the change broke a module that keeps its last good code, or that
	 * could not load, because a module of it never compiled, is not sent; see {@link DevTransformServer.resolveUpdate}.
	 *
	 * An event that changes the page gets its number here, when the server already renders the change, and not when it
	 * leaves: a document made while the event waits for the crawl holds the change. The number of an `update` that is
	 * not sent goes with the next event, such as the error of the save that broke the module, since a page has to know
	 * it: a page one number behind would reload when it reconnects, and lose the state it kept.
	 *
	 * An `error` sent here belongs to no file the server can check, such as a Processor that failed on a batch, so it
	 * stands until the next change of a file.
	 */
	public broadcast(sent: ClientBridgeEvent) {
		const event = changesPage(sent) ? { ...sent, change: ++this.latestChange } : sent;
		appLogger.debug(
			`[HMR] Broadcasting ${event.type} event, path=${event.path || 'all'}, subscribers=${this.bridge.subscriberCount}`,
		);
		if (!namesModule(event)) {
			this.deliver(() => {
				if (event.type === 'error' && event.message !== undefined) this.reportedErrors.add(event.message);
				this.send(event);
			}, false);
			return;
		}
		const since = this.devTransformServer.announcedGeneration;
		this.deliver(async () => {
			try {
				const resolved = await this.resolveModuleEvent(event, since);
				if (resolved === undefined) this.unsentChange = event.change;
				else this.send(resolved);
			} catch (error) {
				appLogger.error(error instanceof Error ? error : new Error(String(error)));
				this.send(event);
			}
		}, true);
	}

	/** Sends an error the manager or the dev server owns, whose end {@link unresolvedErrors} tells. */
	private sendError(message: string): void {
		this.deliver(() => this.send({ type: 'error', message }), false);
	}

	/** Hands `event` to the pages, and keeps {@link shownErrors} as the client does: any event but an `error` clears it. */
	private send(announced: ClientBridgeEvent): void {
		const change = announced.change ?? this.unsentChange;
		const event = change === undefined ? announced : { ...announced, change };
		this.unsentChange = undefined;
		if (event.type !== 'error') this.shownErrors.clear();
		else if (event.message !== undefined) this.shownErrors.add(event.message);
		this.bridge.broadcast(event);
	}

	/**
	 * Runs `send` after every event sent before it has left.
	 *
	 * @param waits - Whether `send` is asynchronous, and so must leave through the queue even when it is empty.
	 */
	private deliver(send: () => void | Promise<void>, waits: boolean): void {
		if (this.pendingBroadcasts === 0 && !waits) {
			send();
			return;
		}
		this.pendingBroadcasts += 1;
		this.broadcastTail = this.broadcastTail.then(async () => {
			try {
				await send();
			} catch (error) {
				appLogger.error(error instanceof Error ? error : new Error(String(error)));
			} finally {
				this.pendingBroadcasts -= 1;
			}
		});
	}

	/** Resolves once every event sent through {@link broadcast} before the call has left. */
	public async flushBroadcasts(): Promise<void> {
		await this.broadcastTail;
	}

	/** `event` with the URL of each module it names, or `undefined` when its own update is not worth sending. */
	private async resolveModuleEvent(event: ClientBridgeEvent, since: number): Promise<ClientBridgeEvent | undefined> {
		const update =
			event.type === 'update' && event.path
				? await this.devTransformServer.resolveUpdate(event.path, since)
				: undefined;
		if (update?.carriesUpdate === false) return undefined;
		const fallback =
			event.fallback &&
			(await Promise.all(event.fallback.map((each) => this.resolveModuleEvent(each, since)))).filter(
				(each) => each !== undefined,
			);
		return {
			...event,
			...(update?.moduleUrl === undefined ? {} : { moduleUrl: update.moduleUrl }),
			...(fallback === undefined ? {} : { fallback }),
		};
	}

	/**
	 * Sends every build error that still stands, after the events already sent.
	 *
	 * @remarks
	 * The server owns which errors stand, and the client forgets the ones it shows on every event but an `error`, so
	 * each of those is followed by all of them. When an error a page shows has ended and no such event cleared it, an
	 * `errors-changed` goes first. A module whose error was found before its source changed is read again to tell.
	 */
	private sendUnresolvedErrors(batch?: number): void {
		this.deliverErrors(batch, false);
	}

	public async settleBuildErrors(): Promise<void> {
		if (this.shownErrors.size > 0 || this.pendingBroadcasts > 0) this.deliverErrors(undefined, true);
		await this.flushBroadcasts();
	}

	/**
	 * @param onlyWhenEnded - Whether to send nothing while every error the pages show still stands, or while a broken
	 * module changed and was not read since, which the batch that reports the change settles.
	 */
	private deliverErrors(batch: number | undefined, onlyWhenEnded: boolean): void {
		const batchField = batch === undefined ? {} : { batch };
		const sendStanding = () => {
			const standing = this.unresolvedErrors();
			for (const message of this.reportedErrors) standing.add(message);
			const ended = [...this.shownErrors].some((message) => !standing.has(message));
			if (onlyWhenEnded && this.devTransformServer.hasUnreadErrors(this.entrypointPaths())) return;
			if (ended) this.send({ type: 'errors-changed', ...batchField });
			else if (onlyWhenEnded) return;
			for (const message of standing) this.send({ type: 'error', message, ...batchField });
		};
		if (this.shownErrors.size === 0 && this.pendingBroadcasts === 0) {
			sendStanding();
			return;
		}
		this.deliver(async () => {
			if (this.shownErrors.size > 0) await this.devTransformServer.refreshErrors(this.entrypointPaths());
			sendStanding();
		}, true);
	}

	private entrypointPaths(): Iterable<string> {
		return this.entrypointRegistry.getRegisteredEntrypoints().keys();
	}

	/**
	 * The build errors that stand now: of the modules the registered entrypoints load, whether a browser requested them
	 * or not, of the requests since the last change, of changed files whose processing failed, of assets a request
	 * failed to build, of the HMR client and of stylesheets.
	 */
	private unresolvedErrors(): Set<string> {
		return new Set([
			...this.devTransformServer.getFailureMessages(this.entrypointPaths()),
			...this.fileChangeErrors.values(),
			...this.requestBuildErrors.values(),
			...(this.hmrClientFailure === undefined ? [] : [this.hmrClientFailure]),
			...getDevelopmentStylesheetService(this.appConfig).failureMessages(),
		]);
	}

	public reportBuildError(source: string, message: string): void {
		this.requestBuildErrors.set(path.resolve(source), message);
		this.sendError(message);
	}

	public async handleFileChanges(filePaths: string[], options: HmrFileChangeOptions = {}): Promise<void> {
		if (filePaths.length === 0 && !options.refreshPages) {
			return;
		}

		this.forgetRequestFailures();
		clearFailedCustomElementScriptPreloads(requireAppRuntime(this.appConfig).customElementSsrPreloadScopes);
		const events: ClientBridgeEvent[] = [];
		const uniqueFilePaths = [...new Set(filePaths.map((candidate) => path.resolve(candidate)))];

		for (const filePath of uniqueFilePaths) {
			try {
				events.push(...(await this.processFileChange(filePath)));
				this.fileChangeErrors.delete(filePath);
			} catch (error) {
				appLogger.error(error instanceof Error ? error : new Error(String(error)));
				this.fileChangeErrors.set(filePath, error instanceof Error ? error.message : String(error));
			}
		}

		if (options.refreshPages) events.push({ type: 'layout-update', timestamp: Date.now() });

		this.broadcastBatchEvents(events, options, uniqueFilePaths);
		this.devTransformServer.announceChanges();
		await this.flushBroadcasts();
		if (this.hmrClientFailure !== undefined) await this.ensureRuntimeReady();
	}

	private async processFileChange(filePath: string): Promise<ClientBridgeEvent[]> {
		const resolvedFilePath = path.resolve(filePath);
		const isRegisteredDevTransformEdit = isRegisteredDevTransformEntrypoint(
			this.entrypointRegistry.getRegisteredEntrypoints(),
			resolvedFilePath,
		);

		if (!isRegisteredDevTransformEdit) {
			this.invalidateDevTransformDependents(resolvedFilePath);
		}

		if (!fileSystem.exists(filePath)) {
			appLogger.debug(`[HMR] Skipping missing file change: ${filePath}`);
			this.clearFailedEntrypointRegistration(filePath);
			return [];
		}

		if (isRegisteredDevTransformEdit) {
			await this.runRegisteredEntrypointChangeHandlers(resolvedFilePath);
			this.devTransformServer.invalidateSource(resolvedFilePath);
		}

		const strategy = this.selectChangeStrategy(filePath);
		appLogger.debug(`[${this.constructor.name}] Selected strategy: ${strategy.constructor.name}`);
		return buildStrategyEvents(await strategy.process(filePath), !isRegisteredDevTransformEdit);
	}

	/**
	 * @remarks
	 * With no browser connected the events are dropped, not queued, and only their change is counted. A page that was
	 * loading or reconnecting meanwhile is then told to reload when it connects, and a tab opened later is not; see
	 * {@link greetClient}. Every event of the batch carries the batch's number, and
	 * the errors that stand after it come last.
	 */
	private broadcastBatchEvents(
		events: ClientBridgeEvent[],
		options: HmrFileChangeOptions,
		filePaths: string[],
	): void {
		const batchEvents = coalesceBatchEvents(events);
		if (options.broadcast === false) return;

		if (this.bridge.subscriberCount === 0) {
			if (batchEvents.length === 0) return;
			this.latestChange += 1;
			const changeLabel = filePaths.length === 1 ? filePaths[0] : 'this file batch';
			appLogger.debug(`[${this.constructor.name}] No browser connected; dropping HMR events for ${changeLabel}`);
			return;
		}

		const batch = nextHmrBatch();
		for (const event of batchEvents) {
			this.broadcast({ ...event, batch });
		}
		this.sendUnresolvedErrors(batch);
	}

	private invalidateDevTransformDependents(changedFilePath: string): void {
		for (const entrypointPath of this.entrypointDependencyGraph.getDependencyEntrypoints(changedFilePath)) {
			this.devTransformServer.invalidateSource(entrypointPath);
		}
		this.devTransformServer.invalidateSource(changedFilePath);
	}

	public consumeRegisteredScriptReloadRequired(filePath: string): boolean {
		const resolved = path.resolve(filePath);
		const required = this.registeredScriptReloadRequired.has(resolved);
		this.registeredScriptReloadRequired.delete(resolved);
		return required;
	}

	private getStrategiesByPriority(): HmrStrategy[] {
		return [...this.strategies].sort((left, right) => right.priority - left.priority);
	}

	public updatesPage(filePath: string, pageFile: string): boolean {
		return this.selectChangeStrategy(filePath).updatesPage(filePath, pageFile);
	}

	public appliesInPlaceOnForeignPages(filePath: string): boolean {
		return this.selectChangeStrategy(filePath).appliesInPlaceOnForeignPages(filePath);
	}

	private selectChangeStrategy(filePath: string): HmrStrategy {
		const strategy = this.getStrategiesByPriority().find((candidate) => {
			try {
				return candidate.matches(filePath);
			} catch (error) {
				appLogger.error(error);
				return false;
			}
		});
		return strategy ?? this.fallbackStrategy;
	}

	/**
	 * @remarks
	 * The Project Watcher batch already marked the server modules of this file dirty through
	 * `applyDevFileChanges`, so the manager neither invalidates them again nor imports them ahead of the
	 * next request that needs them.
	 */
	private async runRegisteredEntrypointChangeHandlers(filePath: string): Promise<void> {
		for (const handler of this.scriptEntrypointChangeHandlers) {
			if ((await handler(filePath)) === true) {
				this.registeredScriptReloadRequired.add(path.resolve(filePath));
			}
		}
	}

	private isPageFile(filePath: string): boolean {
		return requireAppRuntime(this.appConfig).router?.isPageFile(filePath) ?? false;
	}

	private isLayoutFile(filePath: string): boolean {
		return requireAppRuntime(this.appConfig).layoutFiles.has(path.resolve(filePath));
	}

	public getWatchedFiles(): Map<string, string> {
		return this.entrypointRegistry.getWatchedOutputUrls();
	}

	public getRegisteredEntrypoints(): ReadonlyMap<string, ResolvedHmrEntrypoint> {
		return this.entrypointRegistry.getRegisteredEntrypoints();
	}

	public getLatestChange(): number {
		return this.latestChange;
	}

	/** The vendor graph version a page rendered now is stamped with; see {@link DevTransformServer.getVendorGraphVersion}. */
	public getBrowserBuildId(): string {
		return this.devTransformServer.getVendorGraphVersion();
	}

	/**
	 * Greets a client that just connected: tells it to reload when its page was rendered at another vendor graph
	 * version or missed a change of the source, and sends the build errors it missed.
	 *
	 * @remarks
	 * A vendor rebuild that moves the version broadcasts `reload` only to connected clients, and a page's socket
	 * connects after the page loads, so such a rebuild can commit before the page can hear about it. The page sends
	 * its version on connect, and a stale one gets the reload then, so it is never lost.
	 *
	 * A change of the source is announced to connected clients too, and one can come while a page loads, such as a
	 * second save during the reload the first one caused. The page sends the number of the newest change it knows, and
	 * the reload covers whatever it missed. The numbers start again with each server process, which the version of the
	 * vendor graph names, so they are compared only for a page of this process.
	 */
	public greetClient(client: { send(payload: string): void }, { build, change }: ConnectingPage): void {
		const reload = (reason: ClientBridgeEvent['reason']) =>
			client.send(JSON.stringify({ type: 'reload', reason } satisfies ClientBridgeEvent));
		if (build !== null && build !== this.getBrowserBuildId()) reload('outdated-build');
		else if (change !== null && change < this.latestChange) reload('missed-change');
		this.sendPendingBuildErrors(client);
	}

	/**
	 * Sends a browser that just connected the build errors that stand; see {@link unresolvedErrors}.
	 *
	 * @remarks
	 * A build error is broadcast while the failing module is served, which can happen before the page's HMR
	 * socket connects, and a module that serves its last good code gives the page no other sign that it is broken.
	 * They count as shown from then on, so the page is told when one ends.
	 */
	public sendPendingBuildErrors(client: { send(payload: string): void }): void {
		for (const message of this.unresolvedErrors()) {
			this.shownErrors.add(message);
			client.send(JSON.stringify({ type: 'error', message } satisfies ClientBridgeEvent));
		}
	}

	/**
	 * @remarks
	 * A request can end an error with no change of a file, such as a build that passes on a retry, so the pages are told
	 * after the answer.
	 */
	public async tryHandleDevClientRequest(request: Request): Promise<Response | null> {
		const response = await this.devTransformServer.tryHandleRequest(request);
		if (response !== null && this.shownErrors.size > 0) void this.settleBuildErrors();
		return response;
	}

	public getDefaultContext(): DefaultHmrContext {
		return {
			getWatchedFiles: () => this.entrypointRegistry.getWatchedOutputUrls(),
			getRegisteredEntrypoints: () => this.entrypointRegistry.getRegisteredEntrypoints(),
			getModuleUrl: (filePath: string) => this.devTransformServer.registerModule(filePath),
			getSrcDir: () => this.appConfig.absolutePaths.srcDir,
			isPageFile: (filePath: string) => this.isPageFile(filePath),
			isLayoutFile: (filePath: string) => this.isLayoutFile(filePath),
			getEntrypointDependencyGraph: () => this.entrypointDependencyGraph,
			importServerModule: async <T>(filePath: string) =>
				await requireAppRuntime(this.appConfig).moduleLoader.importModule<T>(filePath),
		};
	}

	public stop() {
		this.enabled = false;
		this.hmrClientUrl = undefined;
		this.devToolbarUrl = undefined;
		this.loggedDevToolbarFailure = undefined;
		this.scriptEntrypointChangeHandlers.length = 0;
		this.registeredScriptReloadRequired.clear();
		this.fileChangeErrors.clear();
		this.requestBuildErrors.clear();
		this.reportedErrors.clear();
		this.shownErrors.clear();
		this.hmrClientFailure = undefined;
		this.entrypointRegistry.clearAll();
		this.devTransformServer.reset();
		this.buildInputIndex.clearConsumer('entrypoint');
		const build = this.appConfig.appRuntime?.build;
		if (build?.hmr === this) {
			build.hmr = null;
		}
	}

	protected clearFailedEntrypointRegistration(entrypointPath: string): void {
		this.entrypointRegistry.clearRegistration(entrypointPath);
		this.buildInputIndex.unregister({ consumer: 'entrypoint', key: path.resolve(entrypointPath) });
	}

	/**
	 * @remarks
	 * Resolves once the vendor graph holds every package of the entrypoint's browser closure, so the render that
	 * registers it sends HTML whose modules load without a vendor rebuild; see
	 * {@link DevTransformServer.ensureBrowserGraph}.
	 */
	public async registerEntrypoint(entrypointPath: string): Promise<string> {
		const [outputUrl] = await this.registerEntrypoints([entrypointPath]);
		return outputUrl!;
	}

	public async registerEntrypoints(entrypointPaths: readonly string[]): Promise<string[]> {
		const registered = entrypointPaths.map((entrypointPath) =>
			this.registerDevTransformEntrypoint(entrypointPath, 'page'),
		);
		await this.devTransformServer.ensureBrowserGraph(registered.map(({ normalized }) => ({ path: normalized })));
		return registered.map(({ outputUrl }) => outputUrl);
	}

	public invalidateCompiledModules(): void {
		this.devTransformServer.invalidateAll();
		this.retryFailedRuntime();
	}

	public markFilesChanged(filePaths: readonly string[]): void {
		for (const filePath of filePaths) this.devTransformServer.invalidateSource(filePath);
		this.forgetRequestFailures();
		this.reportedErrors.clear();
	}

	/**
	 * Forgets the failures of requests, which a change of any file can have fixed; one that has not been is recorded
	 * again by the next request.
	 */
	private forgetRequestFailures(): void {
		this.devTransformServer.clearFailures();
		this.requestBuildErrors.clear();
	}

	public markPluginModulesStale(plugins: readonly string[]): void {
		this.devTransformServer.markPluginModulesStale(plugins);
	}

	public resolveModuleUrl(specifier: string, importerPath: string): Promise<string> {
		return this.devTransformServer.resolveImportUrl(specifier, importerPath);
	}

	/**
	 * Crawls the Browser Scripts and builds the vendor graph before the first response.
	 *
	 * @remarks
	 * Entry files are the `.script.` files under the app source; see {@link DevTransformServer.warmupBrowserGraph}.
	 */
	public async warmupBrowserGraph(entryFiles: readonly string[]): Promise<void> {
		await this.devTransformServer.warmupBrowserGraph({ entryFiles });
	}

	/** Registers a Browser Script and, as {@link registerEntrypoint} does, builds its closure's packages first. */
	public async registerScriptEntrypoint(entrypointPath: string): Promise<ResolvedHmrEntrypoint> {
		const { normalized, outputUrl, role } = this.registerDevTransformEntrypoint(entrypointPath, 'script');
		await this.devTransformServer.ensureBrowserGraph([{ path: normalized }]);
		return {
			sourcePath: normalized,
			outputPath: normalized,
			outputUrl,
			role,
		};
	}

	/**
	 * @remarks
	 * The entrypoint is bound in the build input index here, and its closure when the browser first requests it. A Page
	 * the server rendered but no browser has loaded yet, such as a prefetched one, would otherwise count as a
	 * server-only reader of the modules it shares, and an edit to one would reload every tab.
	 */
	private registerDevTransformEntrypoint(
		entrypointPath: string,
		role: ResolvedHmrEntrypoint['role'],
	): { normalized: string; outputUrl: string; role: ResolvedHmrEntrypoint['role'] } {
		const normalized = path.resolve(entrypointPath);
		if (!fileSystem.exists(normalized)) {
			throw new Error(`[HMR] Failed to register ${role} entrypoint: missing source ${normalized}`);
		}

		const outputUrl = this.devTransformServer.registerModule(entrypointPath);
		this.entrypointRegistry.registerTransformModule(entrypointPath, outputUrl, { role });
		this.buildInputIndex.add({ consumer: 'entrypoint', key: normalized }, [normalized]);
		return { normalized, outputUrl, role };
	}

	[Symbol.dispose]() {
		this.stop();
	}
}

function buildStrategyEvents(action: HmrAction, fallbackReload: boolean): ClientBridgeEvent[] {
	if (action.type === 'broadcast' && action.events) {
		return action.events;
	}
	return fallbackReload ? [{ type: 'reload' }] : [];
}

/**
 * @remarks
 * A `reload` makes every other update redundant. Otherwise each distinct update is kept, so edits that touch several
 * islands hot-update each of them, and several layout updates collapse into one soft refresh.
 *
 * An error a strategy sends is placed after the updates, since the client clears the errors it shows whenever a
 * non-error message arrives.
 */
function coalesceBatchEvents(events: ClientBridgeEvent[]): ClientBridgeEvent[] {
	const errors = deduplicateEvents(events.filter((event) => event.type === 'error'));
	const updates = deduplicateEvents(events.filter((event) => event.type !== 'error'));
	if (updates.length <= 1) {
		return [...updates, ...errors];
	}

	if (updates.some((event) => event.type === 'reload')) {
		return [{ type: 'reload' }, ...errors];
	}

	const layoutUpdates = updates.filter((event) => event.type === 'layout-update');
	const others = updates.filter((event) => event.type !== 'layout-update');
	if (layoutUpdates.length <= 1) {
		return [...others, ...layoutUpdates, ...errors];
	}

	return [
		...others,
		{
			type: 'layout-update',
			timestamp: Math.max(...layoutUpdates.map((event) => event.timestamp ?? 0)),
			...(layoutUpdates.some((event) => event.documentChanged) ? { documentChanged: true } : {}),
		},
		...errors,
	];
}

function deduplicateEvents(events: ClientBridgeEvent[]): ClientBridgeEvent[] {
	const uniqueEvents = new Map<string, ClientBridgeEvent>();
	for (const event of events) {
		const key = JSON.stringify([event.type, event.path, event.message]);
		const existing = uniqueEvents.get(key);
		if (existing) {
			uniqueEvents.set(key, {
				...existing,
				...(existing.timestamp !== undefined || event.timestamp !== undefined
					? { timestamp: Math.max(existing.timestamp ?? 0, event.timestamp ?? 0) }
					: {}),
			});
			continue;
		}
		uniqueEvents.set(key, event);
	}
	return [...uniqueEvents.values()];
}

/** Whether an event, or an event of its `fallback`, is an `update` of a module, which leaves with the module's URL. */
function namesModule(event: ClientBridgeEvent): boolean {
	return (event.type === 'update' && Boolean(event.path)) || (event.fallback?.some(namesModule) ?? false);
}
