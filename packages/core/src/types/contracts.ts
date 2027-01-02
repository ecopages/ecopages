import type { PartialData } from './partial.ts';
import type { RenderDelivery } from './streamed-render.ts';
import type { Readable } from 'node:stream';
import type { ComponentIdentity } from './component-identity.ts';
import type { ApiMiddlewareEntry, ListLocals, PageMiddlewareEntry } from './middleware-types.ts';
import type { ViewReference } from './view-reference.ts';
import type { ApiResponseBuilder } from './api-response.ts';
import type { AssetDefinition, ProcessedAsset } from './asset-types.ts';
import type { CacheStats, CacheStrategy } from './cache-types.ts';
import type { LoadTrigger } from '@ecopages/scripts-injector/triggers';
import type { DevTransformBundleContributor } from './dev-transform-types.ts';
import type {
	StandardSchema,
	StandardSchemaResult,
	StandardSchemaSuccessResult,
	StandardSchemaFailureResult,
	StandardSchemaIssue,
	InferOutput,
	StandardSchemaV1,
} from './standard-schema-types.ts';

export type { CacheConfig } from './cache-types.ts';
export type { AssetDefinition, ProcessedAsset } from './asset-types.ts';
export type {
	StandardSchema,
	StandardSchemaResult,
	StandardSchemaSuccessResult,
	StandardSchemaFailureResult,
	StandardSchemaIssue,
	InferOutput,
	StandardSchemaV1,
};

export type HmrStrategyContract = {
	readonly type: number;
	readonly priorityOffset: number;
	readonly priority: number;
	matches(filePath: string): boolean;
	updatesPage(filePath: string, pageFile: string): boolean;
	appliesInPlaceOnForeignPages(filePath: string): boolean;
	process(filePath: string): Promise<HmrAction>;
};

export type GetPageDependenciesContext<T = Record<string, unknown>> = {
	props: PagePropsFor<T>;
	params?: PageParams;
	query?: PageQuery;
};

export type FileOwnedDependencyContribution = EcoComponentDependencies & {
	ownerFile?: string;
};

export type PageDependenciesResult = FileOwnedDependencyContribution & {
	contributions?: FileOwnedDependencyContribution[];
};

export type GetPageDependencies<T = Record<string, unknown>> = (
	context: GetPageDependenciesContext<T>,
) => PageDependenciesResult | undefined | Promise<PageDependenciesResult | undefined>;

export type PageDependenciesInput<T = Record<string, unknown>> = EcoComponentDependencies | GetPageDependencies<T>;

/**
 * What a Dynamic Page's dependency resolver receives.
 *
 * @remarks
 * It has no `props`: the build plans a Dynamic Page without running its `props` hook, and the Page Browser Graph
 * is cached by Params and Query alone, so request data must not decide its dependencies.
 */
export type GetDynamicPageDependenciesContext = Omit<GetPageDependenciesContext, 'props'>;

export type GetDynamicPageDependencies = (
	context: GetDynamicPageDependenciesContext,
) => PageDependenciesResult | undefined | Promise<PageDependenciesResult | undefined>;

export type DynamicPageDependenciesInput = EcoComponentDependencies | GetDynamicPageDependencies;

/**
 * Runtime-agnostic incoming WebSocket frame.
 *
 * Node `ws` delivers text and binary frames; this discriminated
 * union lets handlers deal with both without casts.
 */
export type IncomingWebSocketMessage =
	{ readonly kind: 'text'; readonly text: string } | { readonly kind: 'binary'; readonly data: Uint8Array };

/**
 * Runtime-agnostic outgoing WebSocket payload.
 *
 * Strings are sent as text frames. Anything binary-shaped is sent as binary
 * frames. `Blob` is included for cross-runtime parity and is normalized to a
 * binary frame by each adapter.
 */
export type OutgoingWebSocketMessage = string | Uint8Array | ArrayBuffer | ArrayBufferView | Blob;

/**
 * Close event delivered to `onClose` after a connection terminates.
 */
export interface WebSocketCloseInfo {
	readonly code: number;
	readonly reason: string;
	readonly wasClean: boolean;
}

/**
 * Input passed to a WebSocket handler's `context()` factory.
 *
 * Adapters call `context()` exactly once per accepted upgrade. The returned
 * value becomes `socket.context` and is shared by all lifecycle hooks.
 */
interface WebSocketContextFactoryInput<TParams extends Record<string, string> = Record<string, string>> {
	readonly request: Request;
	readonly kind: string;
	readonly params: TParams;
	readonly search: Readonly<PageQuery>;
	readonly locals?: Record<string, unknown>;
}

/**
 * Runtime-agnostic WebSocket socket view exposed to handlers.
 *
 * Framework-owned fields:
 * - `kind`: the registered route pattern (e.g. '/ws/chat/:roomId')
 * - `params`: dynamic segments captured at match time
 * - `search`: query string parameters, shaped like {@link PageQuery}: a repeated key is an array
 *
 * App-owned field:
 * - `context`: returned by the handler's `context()` factory
 */
export interface EcopagesSocket<TContext = unknown, TParams extends Record<string, string> = Record<string, string>> {
	readonly kind: string;
	readonly params: TParams;
	readonly search: Readonly<PageQuery>;
	readonly context: TContext;
	/** Sends one message. Messages leave in the order of the calls, also after a `Blob`, which is read first. */
	send(message: OutgoingWebSocketMessage): void;
	/**
	 * Sends each chunk of `stream` as a binary message, reading on only as fast as the client receives.
	 *
	 * @remarks
	 * When the connection closes first, `stream` is cancelled and the promise resolves. It rejects when `stream` fails.
	 */
	sendStream(stream: ReadableStream<Uint8Array>): Promise<void>;
	/** Closes the connection after the messages sent before it. */
	close(code?: number, reason?: string): void;
}

/**
 * Connection-lifecycle handler object.
 *
 * The hooks of a connection start in the order `onConnect`, messages, `onClose`: what the client sends while
 * `onConnect` is pending is held, and dropped if the client leaves meanwhile. With an `onMessage` hook the connection
 * closes with 1008 past 1000 held messages, or past 1 MiB or the route's message limit if that is larger.
 * `onClose` runs once for every connection whose `onConnect`
 * succeeded. A hook that throws or rejects is logged, and the connection stays
 * open, except that a failed `onConnect` closes it with 1011 and no other hook runs.
 *
 * All hooks are optional. `context()` is the one-time initializer that
 * produces the per-connection state shared by the lifecycle hooks. Returning
 * a rejected promise from `context()` aborts the upgrade.
 */
export interface EcopagesWebSocketHandler<
	TContext = unknown,
	TParams extends Record<string, string> = Record<string, string>,
> {
	/**
	 * The largest message, in bytes, this route takes from a client; a larger one closes the connection with code 1009,
	 * which `onClose` is told too. The server warns about it once for the route.
	 *
	 * @remarks
	 * A whole number from 1 to 536870888. It counts the bytes of the whole message, not of one fragment.
	 *
	 * @default 1048576 (1 MiB)
	 */
	maxMessageSize?: number;
	context?(input: WebSocketContextFactoryInput<TParams>): TContext | Promise<TContext>;
	onConnect?(socket: EcopagesSocket<TContext, TParams>): void | Promise<void>;
	onMessage?(socket: EcopagesSocket<TContext, TParams>, message: IncomingWebSocketMessage): void | Promise<void>;
	onClose?(socket: EcopagesSocket<TContext, TParams>, event: WebSocketCloseInfo): void | Promise<void>;
	onError?(socket: EcopagesSocket<TContext, TParams>, error: unknown): void | Promise<void>;
}

/**
 * @remarks
 * Mirrors `parseColonParameter`: an empty name, or a dot that ends the segment, leaves the segment a literal.
 */
type WebSocketSegmentParam<TSegment extends string> = TSegment extends `:${infer Name}.${infer Suffix}`
	? Name extends ''
		? never
		: Suffix extends ''
			? never
			: Name
	: TSegment extends `:${infer Name}`
		? Name extends ''
			? never
			: Name
		: never;

type WebSocketParamNames<TPath extends string> = TPath extends `${infer Segment}/${infer Rest}`
	? WebSocketSegmentParam<Segment> | WebSocketParamNames<Rest>
	: WebSocketSegmentParam<TPath>;

/**
 * The `params` a WebSocket route pattern captures, one string per `:name` segment.
 *
 * @remarks
 * A suffixed segment such as `:file.json` captures `file`, as the `websocket` segment syntax does. A segment the
 * router reads as a literal, such as `:name.` or `:...rest`, captures nothing. A path typed only as `string` gives
 * `Record<string, string>`.
 */
export type WebSocketPathParams<TPath extends string> = string extends TPath
	? Record<string, string>
	: { [Name in WebSocketParamNames<TPath>]: string };

/**
 * A WebSocket route built with `defineWebSocket()`: the handler hooks with the route pattern they serve.
 *
 * @remarks
 * `TContext` defaults to `undefined` because a route without `context()` gives every socket an undefined
 * `context`.
 */
export type WebSocketDefinition<TPath extends string = string, TContext = undefined> = EcopagesWebSocketHandler<
	TContext,
	WebSocketPathParams<TPath>
> & {
	path: TPath;
};

export type DependencyLazyTrigger = LoadTrigger;

/**
 * Whether a Component is an Island of its own: `true` hydrates it with the page, a trigger later.
 *
 * @see {@link EcoComponentConfig.island}
 */
export type ComponentIsland = true | DependencyLazyTrigger;

export type DependencyAttributes = Record<string, string>;

export type EcoComponentStylesheetEntry = {
	src?: string;
	content?: string;
	attributes?: DependencyAttributes;
};

/**
 * A Browser Script that `src` names, or an authored inline classic script.
 *
 * @remarks
 * `content` is written into the document as a classic `<script>`, never `type="module"`, exactly as authored. It
 * is never bundled or processed, so it cannot import: core rejects `import`, `export`, `import()`, `import.meta`
 * and a top-level `await`, and a `type` attribute, when it resolves the declaration. Use it for code that must run
 * before first paint, such as applying a stored theme, and keep every other script a file named by `src`.
 * It runs again only when a navigation brings a head that does not already hold the same script, so it must be
 * idempotent.
 *
 * `src` is a path relative to the declaring file (`./x.script.ts`, `../x.script.ts`), or a package specifier such as
 * `@acme/ui/elements`, resolved from the declaring file's folder like an import there, through the package `exports`.
 * Anything that does not start with `./`, `../` or `/` is a package specifier, so `'x.script.ts'` names the package
 * `x.script.ts`, not a sibling file. A specifier no installed package provides fails the build, naming it and the
 * declaring file.
 */
export type EcoComponentScriptEntry =
	| {
			src: string;
			content?: never;
			attributes?: DependencyAttributes;
			lazy?: DependencyLazyTrigger;
			ssr?: boolean;
	  }
	| {
			content: string;
			src?: never;
			attributes?: DependencyAttributes;
			lazy?: never;
			ssr?: never;
	  };

export type LazyTriggerRule =
	| { 'on:idle': { scripts: string[] } }
	| { 'on:interaction': { value: string; scripts: string[] } }
	| { 'on:visible': { value?: string; scripts: string[] } };

export type ResolvedLazyTrigger = {
	triggerId: string;
	rules: LazyTriggerRule[];
};

/**
 * Narrow interface for cache invalidation in API handlers.
 * Exposes only the methods needed for programmatic cache control.
 */
export interface CacheInvalidator {
	/**
	 * Invalidate all cached entries matching any of the provided tags.
	 * @param tags - Array of tags to invalidate
	 * @returns Number of entries invalidated
	 */
	invalidateByTags(tags: string[]): Promise<number>;

	/**
	 * Invalidate cached entries by pathname, across query and fragment variants.
	 * @param paths - Array of URL paths to invalidate
	 * @returns Number of entries invalidated
	 */
	invalidateByPaths(paths: string[]): Promise<number>;

	/**
	 * Clear all cached entries.
	 */
	clear(): Promise<void>;

	/**
	 * Get cache statistics for debugging.
	 */
	stats(): Promise<CacheStats>;
}

/**
 * Context interface for HMR strategies.
 * Provides access to registered entrypoints and build configuration.
 */
export interface DefaultHmrContext {
	/**
	 * Map of registered entrypoint source paths to their dev-transform output URLs.
	 */
	getWatchedFiles(): Map<string, string>;

	getRegisteredEntrypoints(): ReadonlyMap<string, ResolvedHmrEntrypoint>;

	/**
	 * The URL the dev transform server serves the browser module at `filePath` from, without a query.
	 */
	getModuleUrl(filePath: string): string;

	/**
	 * Absolute path to the source directory.
	 */
	getSrcDir(): string;

	/**
	 * True when the Route Registry holds `filePath` as a Page.
	 */
	isPageFile(filePath: string): boolean;

	/**
	 * True when a Page rendered in this session references `filePath` as a Layout.
	 *
	 * @remarks
	 * Layouts are known after route preparation, so a Layout no Page has rendered yet reports `false`.
	 */
	isLayoutFile(filePath: string): boolean;

	/**
	 * Server-side module loader owned by the active app/runtime.
	 */
	importServerModule<T = unknown>(filePath: string | URL): Promise<T>;

	/**
	 * Entrypoint dependency graph for selective HMR invalidation.
	 */
	getEntrypointDependencyGraph(): {
		getDependencyEntrypoints(filePath: string): Set<string>;
	};
}

/**
 * Represents an event broadcast to connected clients via the ClientBridge.
 */
export type ClientBridgeEvent = {
	/**
	 * Event type: 'reload' triggers full refresh, 'update' for JS modules, 'css-update' for stylesheets, 'layout-update' for layout changes,
	 * 'errors-changed' when an error the pages show ended and no other event says so; the errors that still stand follow it
	 */
	type: 'reload' | 'error' | 'errors-changed' | 'update' | 'css-update' | 'layout-update';
	/**
	 * Path to the changed file
	 */
	path?: string;
	/**
	 * Optional message for error or debug info
	 */
	message?: string;
	/**
	 * Timestamp for cache busting
	 */
	timestamp?: number;
	/**
	 * For an `update` of a dev-transform module, the URL the browser imports the changed module at, without the vendor
	 * graph version, which only the document knows. The server sets it, as the URL the importers of the module name.
	 */
	moduleUrl?: string;
	/**
	 * For a `reload`, why, when the page has to recover, which it does through the recovery script's budget:
	 * `outdated-build` says it holds files of a vendor graph the server has replaced, and `missed-change` that the
	 * source changed after the page was rendered and before the page could hear of it.
	 */
	reason?: 'outdated-build' | 'missed-change';
	/**
	 * For an `update`, the events the client applies instead when the module cannot take the update in place:
	 * every handler of the module declined it, or the module has none.
	 */
	fallback?: ClientBridgeEvent[];
	/** For a `layout-update`, that the Html template changed, and with it the document around the page. */
	documentChanged?: boolean;
	/**
	 * The number of the batch of file changes the event belongs to, the same for every event of one batch and higher
	 * for a later one.
	 *
	 * @internal
	 *
	 * @remarks
	 * The server marks the results of a whole batch dirty before it sends any of its events, so a browser module that
	 * refetches the page after an update can share one refetch among the updates of a batch.
	 */
	batch?: number;
	/**
	 * The number of the change of the page the event asks for, higher for each later event. An event that changes
	 * nothing on the page, such as an `error`, has none, unless it carries that of an `update` that was not sent.
	 *
	 * @internal
	 *
	 * @remarks
	 * A page tells the server the newest number it knows when it connects, so the server can tell which pages missed
	 * an event. It is apart from `batch`, since a page can lose its connection between two events of one batch.
	 */
	change?: number;
};

/** What a page says about itself when it connects to the dev server; `null` for what it does not know. */
export type ConnectingPage = {
	/** The vendor graph version it was rendered at, which also names the server process. */
	build: string | null;
	/** The newest {@link ClientBridgeEvent.change} it received, or that its document was rendered after. */
	change: number | null;
};

export interface HmrAction {
	type: 'broadcast' | 'none';
	events?: ClientBridgeEvent[];
}

/**
 * Options for handling a development file change through HMR.
 */
export type HmrFileChangeOptions = {
	broadcast?: boolean;
	/**
	 * Whether the batch created an input of a Processor whose plugin modules it marked stale, so every open page
	 * refetches its server output with one `layout-update`.
	 *
	 * @remarks
	 * No strategy describes a Processor's data: the event a created entry gave depended on which strategy its extension
	 * matched, a full reload for a `.md` or `.json` entry and nothing for a page no strategy reached.
	 */
	refreshPages?: boolean;
};

/**
 * Integration callback for registered `dependencies.scripts` entrypoint changes in development.
 *
 * @remarks
 * Returning `true` marks the script entrypoint as requiring a full page reload instead of an in-place HMR update.
 */
export type RegisteredScriptEntrypointChangeHandler = (filePath: string) => void | boolean | Promise<void | boolean>;

/**
 * Adapter-agnostic interface for broadcasting development events to connected clients.
 * An adapter's bridge extends the shared `ClientBridge`, which implements every event over its `broadcast`.
 */
export interface IClientBridge {
	broadcast(event: ClientBridgeEvent): void;
	reload(): void;
	/** Refreshes the stylesheet the browser loads from `sourceFile`, the source whose processed output changed. */
	cssUpdate(sourceFile: string): void;
	update(path: string): void;
	error(message: string): void;
	subscriberCount: number;
}

export interface ResolvedHmrEntrypoint {
	sourcePath: string;
	/**
	 * Emitted artifact path for disk-based HMR, or the resolved source path for
	 * dev-transform entrypoints where modules are served on demand.
	 */
	outputPath: string;
	outputUrl: string;
	role: 'page' | 'script';
}

/** The route a dev toolbar manifest describes. */
export type DevToolbarRouteInput = {
	routeFile: string;
	integrationName: string;
	pagePackage?: PagePackageResult;
};

/** The dev toolbar manifest script a route's HTML carries at the end of its body. */
export type DevToolbarContribution = { placement: 'body-append'; html: string };

/**
 * Interface for the HMR Manager.
 * Used by integration plugins to register entrypoints and strategies.
 */
export interface IHmrManager {
	/**
	 * Registers a client entrypoint for dev-transform delivery and HMR watching.
	 *
	 * @remarks
	 * Resolves with the module's stable `/assets/__eco_dev__/…` URL (per-file ESM, not a page bundle) once its closure
	 * is crawled and the vendor graph holds every package in it, so a render that awaits it sends HTML whose modules
	 * load from the current vendor build.
	 */
	registerEntrypoint(entrypointPath: string): Promise<string>;

	/**
	 * Registers several client entrypoints, as {@link registerEntrypoint} does, crawling their closures together.
	 *
	 * @remarks
	 * Resolves with each entrypoint's URL once the vendor graph holds every package of every closure, so the modules
	 * of one page, such as all its islands, join one vendor build.
	 */
	registerEntrypoints(entrypointPaths: readonly string[]): Promise<string[]>;

	/**
	 * Registers an integration contributor that supplies per-module transform plugins.
	 */
	registerDevTransformContributor(contributor: DevTransformBundleContributor): void;

	registerScriptEntrypoint(entrypointPath: string): Promise<ResolvedHmrEntrypoint>;

	/**
	 * Drops every compiled browser module, crawl reading and vendor build, so the next request compiles and builds
	 * with the current plugins.
	 *
	 * @remarks
	 * An Integration's `setup()` can change the plugins that compile modules and vendors, such as a retried setup that
	 * provides a transform, so the runtime calls it each time an Integration finishes setup.
	 */
	invalidateCompiledModules(): void;

	/**
	 * Records that files changed, so every browser module compile that read one is redone, and the failures of requests
	 * before the change no longer stand.
	 */
	markFilesChanged(filePaths: readonly string[]): void;

	/**
	 * Tells the connected pages when an error they show no longer stands and nothing sent since has told them.
	 *
	 * @remarks
	 * Call it when a batch of changes is done, whatever it changed: a fix can leave the browser with nothing to update.
	 */
	settleBuildErrors(): Promise<void>;

	/**
	 * Records that the data behind the modules `plugins` provide changed, so every browser module compile that
	 * inlined one is redone.
	 */
	markPluginModulesStale(plugins: readonly string[]): void;

	/** Serves a requested module from the active development transform server, when the path is managed by HMR. */
	tryHandleDevClientRequest(request: Request): Promise<Response | null>;

	/**
	 * Returns the URL a module that imports the package `specifier` is served, the one every importer shares.
	 *
	 * @remarks
	 * A script that links a package loads this URL instead of a copy bundled on its own, so it shares the package's
	 * modules, React for one, with the modules that import it.
	 *
	 * @param importerPath - Path the specifier resolves from.
	 */
	resolveModuleUrl(specifier: string, importerPath: string): Promise<string>;

	/**
	 * Registers a custom HMR strategy.
	 */
	registerStrategy(strategy: HmrStrategyContract): void;

	/**
	 * @remarks
	 * Handlers belong to this HMR session and are cleared when {@link stop} runs. Returning `true` from a handler
	 * forces a full page reload instead of an in-place script update.
	 */
	onScriptEntrypointChanged?(handler: RegisteredScriptEntrypointChangeHandler): void;

	/**
	 * Enables or disables HMR.
	 */
	setEnabled(enabled: boolean): void;

	/**
	 * Stops active HMR watchers and releases dev-time resources.
	 */
	stop(): void;

	/**
	 * Returns whether HMR is enabled.
	 */
	isEnabled(): boolean;

	/**
	 * Broadcasts an HMR event to connected clients.
	 */
	broadcast(event: ClientBridgeEvent): void;

	/**
	 * Shows `message` in the browser overlay for a build error found while answering a request, and replays it to
	 * a browser that connects later.
	 *
	 * @remarks
	 * `source` is the file that failed. The error stays until the next file change, as a dev-transform failure
	 * does; a request that still fails reports it again.
	 */
	reportBuildError(source: string, message: string): void;

	/**
	 * Gets the map of watched files.
	 */
	getWatchedFiles(): Map<string, string>;

	/**
	 * Gets registered dev-transform entrypoints keyed by resolved source path.
	 */
	getRegisteredEntrypoints(): ReadonlyMap<string, ResolvedHmrEntrypoint>;

	/**
	 * Loads the browser dev runtimes (the HMR client and, when configured, the Dev Toolbar client) from an
	 * HTML response. Returns the response unchanged while HMR is disabled.
	 *
	 * @param change - What {@link getLatestChange} returned before the response was made.
	 */
	injectDevClientRuntimes(response: Response, change: number): Promise<Response>;

	/**
	 * Answers an HTML response as an uncached dev document with the dev runtimes, or, when they cannot load, with the
	 * error document that names why.
	 *
	 * @param change - What {@link getLatestChange} returned before the response was made.
	 */
	serveDevDocument(request: Request, response: Response, change: number): Promise<Response>;

	/** The number of the newest {@link ClientBridgeEvent.change}, `0` before the first. */
	getLatestChange(): number;

	/** The dev toolbar manifest a route's HTML carries, or `undefined` while the toolbar is off. */
	getDevToolbarContribution(input: DevToolbarRouteInput): DevToolbarContribution | undefined;

	/**
	 * Gets the default HMR context.
	 */
	getDefaultContext(): DefaultHmrContext;

	/**
	 * Handles all file changes from one watcher batch and coalesces their client update.
	 */
	handleFileChanges(paths: string[], options?: HmrFileChangeOptions): Promise<void>;

	/**
	 * Whether the update sent for a change to `filePath` shows it on the page rendered from `pageFile`; see
	 * `HmrStrategy.updatesPage`.
	 */
	updatesPage(filePath: string, pageFile: string): boolean;

	/**
	 * Whether the strategy that handles a change to `filePath` applies it in place on a page another Integration
	 * renders, through its Island Hosts; see `HmrStrategy.appliesInPlaceOnForeignPages`.
	 */
	appliesInPlaceOnForeignPages(filePath: string): boolean;
}

/**
 * Represents the dependencies for an EcoComponent.
 */
export type EcoComponentDependencies = {
	stylesheets?: Array<string | EcoComponentStylesheetEntry>;
	scripts?: Array<string | EcoComponentScriptEntry>;
	/**
	 * Child components whose assets and foreign-child graph are collected transitively.
	 * Each entry must be an `eco.component()`, `eco.layout()`, or `eco.html()` result
	 * with bound component identity.
	 */
	components?: EcoComponent[];
};

/**
 * Component returned from `eco.component()`, `eco.layout()`, or `eco.html()`.
 *
 * @remarks
 * Used for `dependencies.components` and eco factory return types. Bound
 * component identity is enforced at runtime via `isEcoDeclaredComponent()`.
 */
export type EcoPagesElement = string | Promise<string>;

/**
 * Serializable child payloads accepted by cross-integration deferred rendering.
 *
 * @remarks
 * Covers primitives, arrays, and Kita/Lit-style template results (`strings` /
 * optional `values`). Plain opaque objects are intentionally excluded; foreign
 * composition boundaries reject them before serializers can coerce `String(object)`.
 * Framework-native trees (React nodes, JSX elements) stay outside this type and
 * use EcoEmbed or already-serialized HTML at the boundary.
 */
export type EcoChildren =
	| string
	| Promise<string>
	| number
	| bigint
	| boolean
	| null
	| undefined
	| readonly EcoChildren[]
	| {
			strings: readonly string[];
			values?: readonly EcoChildren[];
	  };

export type EcoComponentConfig = {
	/** Canonical integration, module, and stable component attribution. */
	identity?: ComponentIdentity;
	/**
	 * Explicit integration override for this component.
	 * When provided, this takes precedence over auto-detected integration metadata.
	 */
	integration?: string;
	/**
	 * The layout component to wrap this page during rendering.
	 *
	 * The layout receives the page content as `children` and is responsible for
	 * providing the page structure (header, footer, navigation, etc.).
	 *
	 * @example
	 * ```tsx
	 * // Simple layout (no routing)
	 * const Layout = ({ children }) => <main>{children}</main>;
	 *
	 * // Layout with SPA routing
	 * const Layout = ({ children }) => (
	 *   <EcoRouter page={...} pageProps={...}>
	 *     <Header />
	 *     <PageContent />
	 *   </EcoRouter>
	 * );
	 *
	 * // Page using the layout
	 * const MyPage = eco.page({ layout: Layout, render: () => <h1>Hello</h1> });
	 * ```
	 */
	/** Normalized outer→inner layout stack from `eco.page({ layout: [...] })`. */
	layouts?: EcoComponent[];
	/** Layout entries retained for per-tier prop factories. */
	layoutEntries?: EcoPageLayoutEntry[];
	dependencies?: EcoComponentDependencies;
	/** Set by `eco.component({ island })`: the Component runs in the browser also where its surroundings do not. */
	island?: ComponentIsland;
};

/**
 * The base structure for any EcoPages component.
 */
type EcoComponentBase = {
	/**
	 * The configuration options for the EcoComponent.
	 */
	config?: EcoComponentConfig;
};

/**
 * Checks if a type is `any`.
 */
type IsAny<T> = 0 extends 1 & T ? true : false;

/**
 * A function component type that is framework-agnostic.
 * Uses a broader signature to support both direct calls and HOC wrappers.
 */
export type EcoFunctionComponent<P, R> = {
	(props: P, ...args: any[]): R;
} & EcoComponentBase;

/**
 * Represents an EcoComponent.
 *
 * It can be defined by passing the props type as the first generic,
 * or by passing the component type itself to infer the signature.
 *
 * @template T - The type of the props object or the component function itself.
 * @template C - The type of the rendered element.
 *
 * @example
 * //1. Simplest usage
 * export const MyComponent: EcoComponent<{prop1: string}> = ({prop1}) => {
 *   return <div>...</div>;
 * };
 *
 * @example
 * // 2. Using with HOCs like MobX observer (passing the props type)
 * export const MyObservedComponent: EcoComponent<object> = observer(function MyObservedComponent() {
 *   return <div>...</div>;
 * });
 *
 * @example
 * // 3. Passing the full function signature (Perfect for Generic Components)
 * export const Select: EcoComponent<<T extends object>(props: SelectProps<T>) => JSX.Element> = <T extends object>({
 *   label,
 *   items,
 * }: SelectProps<T>) => {
 *   return <select>...</select>;
 * };
 *
 * @remarks
 * The function-signature test is non-distributive, so a union `P` stays one
 * component that accepts every member of the union. Distributing would give a
 * union of components, which no call can satisfy.
 */
/**
 * A function component type that is framework-agnostic.
 * Uses a broader signature to support both direct calls and HOC wrappers.
 */
export type EcoComponent<P = any, R = any> =
	IsAny<P> extends true
		? EcoFunctionComponent<any, any> | EcoComponentBase
		: [P] extends [(props: infer Props, ...args: any[]) => infer Return]
			? EcoFunctionComponent<Props, Return>
			: EcoFunctionComponent<P, R>;

type ForeignChildInterceptionInput = {
	currentIntegration: string;
	targetIntegration?: string;
	component: EcoComponent;
	props: Record<string, unknown>;
};

type ForeignChildInterceptionResult =
	{ kind: 'inline'; props?: Record<string, unknown> } | { kind: 'resolved'; value: unknown } | undefined;

/**
 * Renderer-provided policy for handing a component to its owning Integration.
 *
 * @remarks
 * Inline results stay in the current renderer. A resolved value is what the parent
 * renders in the component's place, in a form its framework accepts: serialized
 * output, or markup that holds a queue token the renderer completes later. A result that needs no waiting is
 * returned as it is, not in a promise, so a synchronous host can use it.
 */
export interface ForeignChildRuntime {
	interceptForeignChild(
		input: ForeignChildInterceptionInput,
	): ForeignChildInterceptionResult | Promise<ForeignChildInterceptionResult>;
}

/**
 * Represents a page in EcoPages.
 */
export type PageProps<T = unknown> = T & StaticPageContext;

/**
 * Page-level robots directives for the document head and sitemap filtering.
 *
 * @remarks
 * When `index` is `false`, the page is omitted from the auto-generated sitemap
 * for routes whose metadata can be resolved during static export (filesystem
 * pages and `app.static()` views with `metadata`). Defaults when omitted:
 * `index: true`, `follow: true`. A `<meta name="robots">` tag is emitted by the
 * route HTML finalization path when directives differ from those defaults.
 */
export interface PageRobotsMetadata {
	index?: boolean;
	follow?: boolean;
	nocache?: boolean;
}

/**
 * Represents the metadata for a page.
 */
export interface PageMetadataProps {
	title: string;
	description: string;
	image?: string;
	url?: string;
	keywords?: string[];
	robots?: PageRobotsMetadata;
}

/**
 * Configuration for automatic `sitemap.xml` generation during static export.
 *
 * @remarks
 * Disabled by default. When enabled, the sitemap is written after every page,
 * so files generated during export can be listed via `extraUrls`. Use `exclude` for bulk pathname filters and `metadata.robots.index: false`
 * for page-level noindex that also removes the URL from the sitemap when metadata
 * is available during export.
 */
export interface SitemapConfig {
	/** Emit sitemap.xml during static generation. @default false */
	enabled?: boolean;
	/** Output file name. @default "sitemap.xml" */
	fileName?: string;
	/**
	 * URLs to include that the build does not list itself, such as "/rss.xml" or a Dynamic Page's.
	 *
	 * @remarks
	 * Relative paths are resolved against `baseUrl`. Absolute `http(s)` URLs pass
	 * through. Both keep the trailing slash as written. Always appended after page URLs; not filtered by `exclude` or page robots.
	 */
	extraUrls?: string[];
	/**
	 * Pathname patterns to exclude even if a page exists.
	 *
	 * @remarks
	 * Supported patterns: exact paths (`/admin`) and prefix wildcards (`/admin/**`).
	 * Unsupported patterns are treated as exact matches. This is not a full glob engine.
	 */
	exclude?: string[];
}

/**
 * Slim route descriptor for static-export hooks and runtime consumers.
 */
export interface EcopagesRouteInfo {
	/** Resolved URL pathname, e.g. `/blog/my-post`. */
	pathname: string;
	/** Route params for dynamic routes. Catch-all params contain decoded path-segment arrays. */
	params: PageParams;
}

/**
 * Represents the props for the head of a page.
 */
export interface PageHeadProps<T = EcoPagesElement> {
	metadata: PageMetadataProps;
	dependencies?: EcoComponentDependencies;
	children?: T;
}

/**
 * Represents the props for a route layout.
 */
export interface LayoutProps<T = EcoPagesElement> {
	children: T;
}

/**
 * Represents the props for the HTML template of a page.
 */
export interface HtmlTemplateProps<T = EcoPagesElement> extends PageHeadProps<T> {
	children: T;
	language?: string;
	headContent?: T;
	pageProps: Record<string, unknown>;
}

/**
 * A layout factory context whose `params`, `query` and `locals` are all optional, and whose `locals` has no keys.
 *
 * @remarks
 * A shared layout entry whose factory takes it is accepted on any Page. An entry that reads locals annotates the
 * ones it reads on its factory parameter instead, so only a Page whose middleware provides them accepts it. A
 * factory written in `eco.page({ layout })` is typed with {@link LayoutRequestContext} or {@link LayoutBuildContext},
 * from the Page's Cache Strategy and middleware list.
 */
export type LayoutPropsContext = {
	params?: PageParams;
	query?: PageQuery;
	locals?: {};
};

/**
 * What a layout entry's `props` factory receives on a Static or revalidating Page: no request exists, so it has no
 * `locals`.
 */
export type LayoutBuildContext = Omit<LayoutPropsContext, 'locals'>;

/**
 * What a layout entry's `props` factory receives on a Dynamic Page.
 *
 * @typeParam TLocals - The Locals the Page's middleware provided, typed from its `middleware` list.
 */
export type LayoutRequestContext<TLocals = {}> = LayoutBuildContext & {
	readonly locals: Readonly<TLocals>;
};

/**
 * One normalized layout tier in a page layout stack (outer→inner), as stored on page config.
 */
export type EcoPageLayoutEntry = {
	component: EcoComponent;
	props?: (context: LayoutRequestContext) => Record<string, unknown>;
};

/**
 * A layout tier with a props factory, as written in `eco.page({ layout })`.
 *
 * @typeParam TContext - What the factory receives. `eco.page()` sets it from the Page, so a factory written inline
 * reads the Page's typed `locals`; an entry shared by many Pages annotates the `locals` it reads on the factory
 * parameter, and a Page whose middleware does not provide them does not compile.
 */
export type EcoPageLayoutEntrySpec<E = EcoPagesElement, TContext = LayoutPropsContext> = {
	component: EcoLayoutComponent<E>;
	props?: (context: TContext) => Record<string, unknown>;
};

/**
 * Layout declaration accepted by `eco.page()`: an `eco.layout()` result, a plain function typed with
 * {@link LayoutProps}, or an entry that adds a props factory to either.
 *
 * @remarks
 * Array order is outer→inner, matching Next.js App Router segment nesting. A function with fewer parameters is
 * still assignable, so the type cannot prove that a layout renders `children`; layout composition checks that
 * when it renders the page.
 */
export type EcoPageLayoutSpec<E = EcoPagesElement, TContext = LayoutPropsContext> =
	EcoLayoutComponent<E> | EcoPageLayoutEntrySpec<E, TContext>;

/**
 * One or more layout tiers for `eco.page({ layout })`.
 *
 * @remarks
 * When an array, order is **outer → inner** (outermost layout wraps all inner tiers).
 * Normalized at factory time to `config.layouts` and `config.layoutEntries`.
 */
export type EcoPageLayouts<E = EcoPagesElement, TContext = LayoutPropsContext> =
	EcoPageLayoutSpec<E, TContext> | EcoPageLayoutSpec<E, TContext>[];

/**
 * A layout component: an `eco.layout()` result or a plain function that takes {@link LayoutProps}.
 */
export type EcoLayoutComponent<T = EcoPagesElement> = EcoComponent<LayoutProps<T>, T>;

/**
 * Represents an HTML shell component created with eco.html().
 */
export type EcoHtmlComponent<T = EcoPagesElement> = EcoComponent<HtmlTemplateProps, T>;

/**
 * Props passed to semantic HTML error pages (`pages/{status}.*` and `app.*()` loaders).
 *
 * @remarks
 * `status` is the HTTP status being rendered. `message` is the public `HttpError`
 * text for 4xx page-pipeline failures; unmatched URLs omit it. `stack` is only
 * passed for 5xx pages in development. Semantic error pages render outside the page middleware pipeline, so their
 * layout factories receive empty `locals`.
 */
export interface ErrorPageTemplateProps extends Omit<HtmlTemplateProps, 'children'> {
	status: number;
	message?: string;
	stack?: string;
}

/**
 * Represents the parameters for a page.
 * The keys are strings, and the values can be either a string or an array of strings.
 */
export type PageParams = Record<string, string | string[]>;

/**
 * Query parameters parsed from the URL.
 *
 * @remarks
 * A key that appears once is a string. A key repeated in the URL (`?tag=a&tag=b`)
 * is an array of its values in URL order, never just its last value. Page props,
 * API handlers (`ctx.query` and the value a query schema validates) and WebSocket
 * `search` all share this shape, so a schema that expects a plain string rejects
 * a repeated key with HTTP 400. Accept both with
 * `z.union([z.string(), z.array(z.string())])`.
 */
export type PageQuery = Record<string, string | string[]>;

/**
 * Represents the context object for a static page.
 */
export type StaticPageContext = {
	params?: PageParams;
	query?: PageQuery;
};

/**
 * One page that `paths` lists at build.
 */
export type PagePath = { params: PageParams };

/**
 * A Processor as build-time app code sees it in `appConfig.processors`.
 *
 * @remarks
 * Only its name is public. A package that owns a Processor recognises its own instance, such as by a brand
 * registered with `Symbol.for`, and reads the members it declares there.
 */
export type RegisteredProcessor = { readonly name: string };

export type EcoPagesAppConfig = {
	baseUrl: string;
	basePath: string;
	rootDir: string;
	srcDir: string;
	publicDir: string;
	pagesDir: string;
	includesDir: string;
	distDir: string;
	workDir: string;
	templatesExt: string[];
	robotsTxt?: { preferences: Record<string, string[]> };
	sitemap: SitemapConfig;
	/**
	 * The Site Path of the sitemap the build writes, such as `/sitemap.xml`, or `null` when it writes none.
	 *
	 * @remarks
	 * A production start has no `sitemap` config, which is build-only, so read this value to link the sitemap from a
	 * Page that may render at request time.
	 */
	sitemapPath: string | null;
	additionalWatchPaths: string[];
	devPrewarmPaths?: string[];
	defaultMetadata: PageMetadataProps;
	absolutePaths: {
		config: string;
		configModuleFiles: string[];
		/**
		 * The module the config was loaded from, when that is a build of `config`, such as the config graph of
		 * `ecopages build` and `ecopages dev`. A Worker that loads the config imports this file.
		 */
		configModule?: string;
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
	devToolbar?: {
		enabled?: boolean;
		package?: string;
	};
	/**
	 * The registered Processors, by name, for build-time code that reads what one owns, such as a Generated File
	 * that reads a content entry through the content processor.
	 *
	 * @remarks
	 * Empty at a production start, which registers no Processor: a Page hook that runs there, such as a revalidating
	 * Page's `props`, finds none.
	 */
	processors: ReadonlyMap<string, RegisteredProcessor>;
};

export type PagePropsFor<T> =
	T extends GetProps<infer P>
		? P & { params?: PageParams; query?: PageQuery }
		: T & { params?: PageParams; query?: PageQuery };

type PageRenderComponent<T> = EcoComponent<PagePropsFor<T>>;

type PageStaticsBase<T> = {
	stream?: boolean;
	paths?: GetPaths;
	metadata?: GetMetadata<T>;
	middleware?: readonly PageMiddlewareEntry[];
};

/**
 * A Cache Strategy that stores the rendered HTML, so no request exists when the `props` hook runs.
 */
export type StaticCacheStrategy = Exclude<CacheStrategy, 'dynamic'>;

/**
 * What a Page's `cache` function receives on each render.
 *
 * @remarks
 * `props` is what the Page's `props` hook returned, as `metadata` receives it.
 */
export type GetCacheStrategyContext<T = Record<string, unknown>> = Required<StaticPageContext> & {
	props: T;
};

/**
 * A Cache Strategy computed from the route's Params and the Page's props, so a Page tags itself per entity.
 *
 * @remarks
 * It runs on every render of the Page, including a background regeneration, and the page cache stores the strategy
 * it returns with the entry.
 */
export type GetCacheStrategy<T = Record<string, unknown>> = (
	context: GetCacheStrategyContext<T>,
) => StaticCacheStrategy;

/**
 * The `cache` a Static or revalidating Page declares: a fixed strategy, or a function that computes it per render.
 */
export type StaticCacheStrategyInput<T = Record<string, unknown>> = StaticCacheStrategy | GetCacheStrategy<T>;

/**
 * What `eco.page()` keeps on a Static or revalidating Page: its `props` hook receives the build context.
 */
export type StaticPageStatics<T> = PageStaticsBase<T> & {
	cache?: StaticCacheStrategyInput<T>;
	props?: GetProps<T>;
	resolveDependencies?: GetPageDependencies<T>;
};

/**
 * What `eco.page()` keeps on a Dynamic Page: its `props` hook is the request handler and receives the request
 * context.
 */
export type DynamicPageStatics<T> = PageStaticsBase<T> & {
	cache: 'dynamic';
	props?: GetRequestProps<T>;
	resolveDependencies?: GetDynamicPageDependencies;
};

export type StaticEcoPageComponent<T> = PageRenderComponent<T> & StaticPageStatics<T>;

export type DynamicEcoPageComponent<T> = PageRenderComponent<T> & DynamicPageStatics<T>;

/**
 * A Page as `eco.page()` returns it.
 *
 * @remarks
 * A union on `cache`, so a caller branches on it before calling the `props` or dependency hook, which receive
 * different contexts.
 */
export type EcoPageComponent<T> = StaticEcoPageComponent<T> | DynamicEcoPageComponent<T>;

/**
 * The function that lists the Params a page is known for at build time.
 *
 * @remarks
 * Returns `[{ params }]` directly. The Cache Strategy decides what the build does with each entry.
 */
export type GetPaths = (context: { appConfig: EcoPagesAppConfig; runtimeOrigin: string }) => Promise<PagePath[]>;

/**
 * The context object for the getMetadata function.
 */
export type GetMetadataContext<T = Record<string, unknown>> = Required<StaticPageContext> & {
	props: T;
	appConfig: EcoPagesAppConfig;
};

/**
 * The function that returns the metadata for a page.
 */
export type GetMetadata<T = Record<string, unknown>> = (
	context: GetMetadataContext<T>,
) => PageMetadataProps | Promise<PageMetadataProps>;

/**
 * What the `props` hook of a Static or revalidating Page receives. No request exists when it runs: at build, and
 * when a revalidating Page regenerates.
 */
export type PageBuildContext = {
	params: PageParams;
	appConfig: EcoPagesAppConfig;
	runtimeOrigin: string;
};

/**
 * What the `props` hook of a Dynamic Page receives on each request.
 *
 * @typeParam TLocals - The Locals the Page's middleware provided, typed from its `middleware` list.
 */
export type PageRequestContext<TLocals = {}> = PageBuildContext & {
	request: Request;
	query: PageQuery;
	readonly locals: Readonly<TLocals>;
};

/**
 * The `props` hook of a Static or revalidating Page.
 *
 * @remarks
 * Returns the props object directly. `paths` lists the Params known at build, and the hook receives each of them.
 */
export type GetProps<T> = ((context: PageBuildContext) => T | Promise<T>) &
	((context: PageBuildContext) => WithoutRouteProps<T> | Promise<WithoutRouteProps<T>>);

/**
 * Keys a Page's `props` hook may not return.
 *
 * @remarks
 * The route sets them on what `render` receives, after the props, so a prop of the same name would never reach
 * `render` while `metadata` read it.
 */
export type NoRouteProps = { params?: never; query?: never };

/**
 * `T` with every object member barred from {@link NoRouteProps} keys.
 *
 * @remarks
 * The props hook types pair it with a plain `T | Promise<T>` signature that infers `T`: inferring through this
 * conditional would take one branch of a union return, and `null` or `undefined` returns pass unchanged. The
 * conditional stays deferred for a type parameter, so a hook that returns a caller's generic `T` does not type-check
 * against it; such a wrapper passes a concrete props type.
 */
type WithoutRouteProps<T> = T extends object ? T & NoRouteProps : T;

/**
 * The `props` hook of a Dynamic Page: the Page's request handler, run on every request and never by the build.
 */
export type GetRequestProps<T, TLocals = {}> = ((context: PageRequestContext<TLocals>) => T | Promise<T>) &
	((context: PageRequestContext<TLocals>) => WithoutRouteProps<T> | Promise<WithoutRouteProps<T>>);

/**
 * Represents a page file in EcoPages.
 *
 * @remarks
 * The Page declares its Cache Strategy on its default export; a module that still exports `cache` fails to load.
 * @template T - The type of the page props.
 */
export type EcoPageFile<T = unknown> = T & {
	default: EcoComponent<any, any>;
};

/**
 * The options for the route renderer.
 */
export type RouteRendererOptions = {
	file: string;
	params?: PageParams;
	query?: PageQuery;
	/** The request's locals store, as the Page's middleware left it. */
	locals?: Record<string, unknown>;
	/**
	 * The incoming request, set only for a request-time render of a Dynamic Page.
	 *
	 * @remarks
	 * A Dynamic Page's `props` hook receives it with `query` and `locals`, and cannot run without it.
	 */
	request?: Request;
	/**
	 * Aborts when the client that asked for this render disconnects.
	 *
	 * @remarks
	 * Core ignores it for a render whose result is cached, since other requests can wait for that one.
	 */
	signal?: AbortSignal;
	/**
	 * The CSP nonce for the script and style tags of this render.
	 *
	 * @remarks
	 * Only a Dynamic Page or an explicit view can take one; the render of any other Page fails with it.
	 */
	nonce?: string;
	/**
	 * Preloaded page module from request-time inspection.
	 *
	 * @remarks
	 * When present, render preparation reuses this module instead of importing the
	 * page file again for the same request.
	 */
	pageModule?: EcoPageFile;
	/**
	 * Extra props merged into the page props for this render.
	 * @remarks Used by semantic error pages (for example development `message` /
	 * `stack` on the custom 500 page).
	 */
	props?: Record<string, unknown>;
	/**
	 * Skips the page's `props` hook for this render.
	 * @remarks Set when the caller already holds the final props, as the caller of an
	 * explicit view does. `props` then replaces the hook's result instead of being
	 * merged into it, and metadata sees the same props.
	 */
	skipPropsHook?: boolean;
};

/**
 * The body of the route renderer.
 */
export type RouteRendererBody = BodyInit | Readable;

/**
 * Result of rendering a route, including body and optional cache configuration.
 */
export type RouteRenderResult = {
	body: RouteRendererBody;
	/** Cache strategy from page component's eco.page({ cache }) option */
	cacheStrategy?: CacheStrategy;
	/** Source paths observed during render preparation for HTML cache invalidation. */
	sourceDependencyPaths?: readonly string[];
	/** Page metadata the document was rendered with. */
	metadata?: PageMetadataProps;
	/** Set when `body` is a stream that sends late content after its shell, so it must not be buffered or cached. */
	streamed?: true;
};

export type PageClientPlanIslandEntry = {
	component: EcoComponent;
	file: string;
	integrationName: string;
	/**
	 * Set when the Component is an Island by its own `island` option alone, and only the tree of the Page renders it, so
	 * it is none where that tree hydrates.
	 */
	declared?: true;
};

export type PageClientPlan = {
	currentIntegrationName: string;
	integrationNames: Set<string>;
	lazyTriggers: ResolvedLazyTrigger[];
	lazyClientEntries: AssetDefinition[];
	lazyConfigs: EcoComponentConfig[];
	islandEntries: PageClientPlanIslandEntry[];
	sourceComponents: EcoComponent[];
};

export type PageClientBrowserAssets = {
	processedAssets: ProcessedAsset[];
	lazyTriggers: ResolvedLazyTrigger[];
};

/** What one Integration's `buildIslandClientAssets` hook built. Core resolves the lazy triggers from all of them. */
export type IslandClientAssets = Pick<PageClientBrowserAssets, 'processedAssets'>;

export type PageClientBuildEntry = {
	dependency: AssetDefinition;
};

/**
 * The options for the integration renderer.
 */
export type IntegrationRendererRenderOptions<C = EcoPagesElement> = RouteRendererOptions & {
	props?: Record<string, unknown>;
	metadata: PageMetadataProps;
	HtmlTemplate: EcoHtmlComponent<C>;
	Page: EcoComponent<PageProps, C>;
	Layouts?: EcoComponent[];
	Layout?: EcoComponent;
	layoutEntries?: EcoPageLayoutEntry[];
	dependencies?: EcoComponentDependencies;
	/** Components returned by the page's dependency resolver, available to Integration render hooks. */
	pageDependencyComponents?: ReadonlyArray<EcoComponent | Partial<EcoComponent>>;
	resolvedDependencies: ProcessedAsset[];
	pagePackage?: PagePackageResult;
	pageProps?: Record<string, unknown>;
	cacheStrategy?: CacheStrategy;
};

export type InternalRouteRendererOptions = RouteRendererOptions &
	Pick<InternalIntegrationRendererRenderOptions, 'partial'>;

type InternalRenderState = {
	sourceDependencyPaths?: readonly string[];
	pageClientPlan?: PageClientPlan;
	preparedGraphComponents?: ReadonlyMap<string, boolean>;
};

/** The options of a render of a whole document, the only ones Integration hooks receive. */
export type DocumentRenderOptions<C = EcoPagesElement> = IntegrationRendererRenderOptions<C> &
	InternalRenderState & { partial?: undefined };

/** The options of a partial render, which has no Html template. */
export type PartialRenderOptions<C = EcoPagesElement> = Omit<IntegrationRendererRenderOptions<C>, 'HtmlTemplate'> &
	InternalRenderState & {
		/** Renders the view's own fragment: no Layouts, Html template, Page Browser Graph or document finalization. */
		partial: true;
		HtmlTemplate?: undefined;
	};

export type InternalIntegrationRendererRenderOptions<C = EcoPagesElement> =
	DocumentRenderOptions<C> | PartialRenderOptions<C>;

/**
 * Structured page asset package produced after dependency resolution.
 *
 * `assets` retains the full processed asset list, while the remaining fields
 * split that list into the subsets used during final HTML injection and
 * renderer-owned follow-up work.
 */
export interface PagePackageResult {
	/**
	 * Full processed asset list before any page-level partitioning.
	 */
	assets: ProcessedAsset[];
	/**
	 * Optional structured Page Browser Graph carried through route preparation.
	 */
	pageBrowserGraph?: PageBrowserGraphResult;
	/**
	 * Assets that should still be injected into the final HTML document.
	 */
	htmlAssets: ProcessedAsset[];
	/**
	 * Primary page-owned browser entry when one was identified during packaging.
	 */
	pageScript?: ProcessedAsset;
	/**
	 * Primary page-owned stylesheet when one was identified during packaging.
	 */
	pageStylesheet?: ProcessedAsset;
	/**
	 * Inline assets that remain embedded directly in the document.
	 */
	inlineAssets: ProcessedAsset[];
	/**
	 * Assets kept outside the main page package so callers can manage them explicitly.
	 */
	separateAssets: ProcessedAsset[];
	/**
	 * Browser chunks needed after initial page bootstrap, including eager lazy-entry bundles.
	 */
	dynamicChunks: ProcessedAsset[];
}

/**
 * Page-scoped browser output planned before final HTML packaging.
 *
 * This shape keeps page-browser ownership explicit without forcing downstream
 * HTML packaging to understand how integrations discovered the graph. Entry
 * assets represent the initial page bootstrap outputs, while chunk assets stay
 * separate so callers can preserve lazy/shared chunk identity until the point
 * they intentionally flatten for page packaging.
 */
export interface PageBrowserGraphResult {
	/**
	 * Processed assets needed for the initial page browser bootstrap.
	 */
	entryAssets: ProcessedAsset[];
	/**
	 * Processed browser chunks referenced after the initial page bootstrap.
	 */
	chunkAssets: ProcessedAsset[];
}

export type PageBrowserGraphContributionContext = {
	file: string;
	pageModule: EcoPageFile;
	props?: Record<string, unknown>;
	params?: PageParams;
	query?: PageQuery;
	dependencyInstanceKey?: string;
};

/**
 * What an Integration's contribution hook names for one Page Browser Graph.
 *
 * @remarks
 * The production prebuild calls the hook while it plans routes, before the app-wide browser build, so the hook
 * names what core should process and processes nothing itself: core processes `dependencies`, `components` and
 * `bundledScripts` when it resolves the graph, and plans their scripts for the app-wide build.
 */
export interface PageBrowserGraphDeclaration {
	dependencies?: AssetDefinition[];
	/** Components whose Dependencies join the graph; their scripts share chunks with every other component script. */
	components?: ReadonlyArray<EcoComponent | Partial<EcoComponent>>;
	/** Scripts declared outside any component's Dependencies that the app-wide build bundles with the graph. */
	bundledScripts?: AssetDefinition[];
	/** Source files that should invalidate this graph entry when they change. */
	watchPaths?: string[];
}

/** What one Page Browser Graph receives once core processed a declaration or a Page's own Dependencies. */
export interface PageBrowserGraphContribution {
	dependencies?: AssetDefinition[];
	assets?: ProcessedAsset[];
	/** Source files that should invalidate this graph entry when they change. */
	watchPaths?: string[];
}

type OwnershipValidationErrorCode = 'UNKNOWN_INTEGRATION_OWNER' | 'MISSING_COMPONENT_METADATA';

export interface OwnershipValidationError {
	code: OwnershipValidationErrorCode;
	message: string;
	componentId?: string;
	componentFile?: string;
	integrationName?: string;
}

export type OwnershipPlanNodeSource = 'route' | 'page' | 'layout' | 'html-template' | 'dependency';

/**
 * Shared execution-scoped context threaded through foreign-child renders.
 *
 * Integrations can extend this with renderer-local runtime keys, but the cache
 * and optional component instance identity are shared across all renderers.
 */
export interface BaseIntegrationContext {
	rendererCache?: Map<string, unknown>;
	componentInstanceId?: string;
}

/**
 * Shared input for renderer-owned component execution.
 *
 * @remarks
 * `children` stays `unknown` at this boundary so integrations can receive
 * queued tokens, already-serialized HTML, or framework-native values before
 * their own placement rules apply. Opaque values must be rejected or converted
 * by foreign-child interception before string serializers run; adapters keep
 * framework-specific placement (React raw HTML, Lit slot markers).
 */
export interface ComponentRenderInput<TIntegrationContext extends BaseIntegrationContext = BaseIntegrationContext> {
	component: EcoComponent;
	props: Record<string, unknown>;
	children?: unknown;
	integrationContext?: TIntegrationContext;
	/** Present while a route or view renders, for a render that waits for content of its own. */
	delivery?: RenderDelivery;
	/** The part of the document this renders, unset for any other Component. Only these parts can stream. */
	documentPart?: 'page' | 'layout' | 'html';
	/**
	 * Whether the browser hydrates what this renders. Core sets it for each render of its own.
	 *
	 * @remarks
	 * True for the Page and own Layouts of an Integration that declares `hydratesPages`, for every render core queues
	 * as a Foreign Child (a declared Island included), and for a partial root declared `island`. False for the Html
	 * template, a Layout of another Integration and any other partial root. The owning Integration decides whether a
	 * Foreign Child gets a root: React renders one with children as static HTML.
	 */
	hydrates?: boolean;
}

/**
 * @remarks
 * A render carries no assets. Route preparation builds the page package from the
 * prepared component graph before any component renders.
 */
export interface ComponentRenderResult {
	html: string;
	integrationName: string;
	/** Attributes core sets on the root element of `html`. It drops them when `html` has no single root element. */
	rootAttributes?: Record<string, string>;
}

/**
 * Services available to API handlers.
 */
interface ApiHandlerServices {
	/**
	 * Cache invalidation service.
	 * Null when caching is disabled.
	 */
	cache: CacheInvalidator | null;
}

/**
 * Options for a response.
 */
export interface ResponseOptions {
	status?: number;
	headers?: HeadersInit;
}

/**
 * Options for rendering a view.
 */
export interface RenderOptions extends ResponseOptions {
	/**
	 * The CSP nonce of this request, as its `Content-Security-Policy` header names it. It goes on the script and
	 * style tags core writes in the response, in place of the `nonce` of the handler's context.
	 */
	nonce?: string;
}

/**
 * Context for rendering views in route handlers.
 * Provides methods to render eco.page views and return formatted responses.
 */
export interface RenderContext {
	/**
	 * Render an eco.page view with full layout and includes.
	 *
	 * @remarks
	 * Pass an imported view. Core resolves Integration-owned imports at render
	 * time so a save reloads in development and production reads the built module.
	 */
	render<P = Record<string, unknown>>(
		view: EcoComponent<P> | ViewReference<P>,
		props?: P,
		options?: RenderOptions,
	): Promise<Response>;

	/**
	 * Renders a Component or View without Layouts or the Html shell. The response includes an inert asset manifest when the partial needs dependencies.
	 *
	 * @remarks
	 * Pass an imported view. Core resolves Integration-owned imports at render
	 * time so a save reloads in development and production reads the built module.
	 */
	renderPartial<P = Record<string, unknown>>(
		view: EcoComponent<P> | ViewReference<P>,
		props: P,
		options?: RenderOptions,
	): Promise<Response>;

	/** Renders a partial and returns its HTML and asset URLs for a custom response. */
	renderPartialData<P = Record<string, unknown>>(
		view: EcoComponent<P> | ViewReference<P>,
		props: P,
		options?: Pick<RenderOptions, 'nonce'>,
	): Promise<PartialData>;

	/**
	 * Return a JSON response.
	 * @param data - Data to serialize as JSON
	 * @param options - Optional status code and headers
	 */
	json(data: unknown, options?: ResponseOptions): Response;

	/**
	 * Return an HTML response.
	 * @param content - HTML string content
	 * @param options - Optional status code and headers
	 */
	html(content: string, options?: ResponseOptions): Response;
}

/**
 * Context provided to the API handler.
 */
export interface ApiHandlerContext<TRequest extends Request = Request, TServer = any> extends RenderContext {
	request: TRequest;
	/** Dynamic segments are strings; catch-all segments are arrays of decoded path segments. */
	params: PageParams;
	response: ApiResponseBuilder;
	server: TServer;
	/**
	 * The CSP nonce of this request.
	 *
	 * @remarks
	 * Middleware sets it, before `next()`, where it writes the `Content-Security-Policy` header that names it. Core puts
	 * it on every script, preload and stylesheet tag it writes for the Page, or for the view a handler renders.
	 */
	nonce?: string;
	/**
	 * The locals the route's middleware provided, typed from its `middleware` list. Without one it has no keys.
	 */
	locals: {};
	/**
	 * Services available to the API handler.
	 */
	services: ApiHandlerServices;
	/**
	 * Request body validated by `schema.body`.
	 *
	 * - Without `schema.body`: `undefined`
	 * - With `schema.body`: the validated body, typed from the schema
	 *
	 * For raw access to the request body stream, use `ctx.request.body`.
	 *
	 * @example With validation
	 * ```typescript
	 * import { z } from 'zod';
	 *
	 * app.post('/posts', async (ctx) => {
	 *   const { title, author } = ctx.body; // { title: string; author: string }
	 *   return ctx.json({ title, author });
	 * }, {
	 *   schema: {
	 *     body: z.object({ title: z.string(), author: z.string() })
	 *   }
	 * });
	 * ```
	 *
	 * Validation runs before the handler executes. Invalid requests receive a 400 response.
	 */
	body?: unknown;
	/**
	 * Parsed and optionally validated query parameters.
	 *
	 * - Without `schema.query`: query params as strings, or arrays when a key is repeated
	 * - With `schema.query`: the validated query, typed from the schema
	 *
	 * Repeated query keys are represented as arrays, matching `PageQuery` on page props.
	 *
	 * @example Pagination with type coercion
	 * ```typescript
	 * import { z } from 'zod';
	 *
	 * app.get('/posts', async (ctx) => {
	 *   const { page, limit, sortBy } = ctx.query;
	 *   // page: number, limit: number, sortBy: 'date' | 'title' | 'views'
	 *   return ctx.json({ page, limit, sortBy });
	 * }, {
	 *   schema: {
	 *     query: z.object({
	 *       page: z.coerce.number().min(1).default(1),
	 *       limit: z.coerce.number().min(1).max(100).default(20),
	 *       sortBy: z.enum(['date', 'title', 'views']).default('date')
	 *     })
	 *   }
	 * });
	 * ```
	 *
	 * @example Search with filters
	 * ```typescript
	 * app.get('/search', async (ctx) => {
	 *   const { q, category } = ctx.query;
	 *   return ctx.json({ results: await search(q, category) });
	 * }, {
	 *   schema: {
	 *     query: z.object({
	 *       q: z.string().min(2).max(100),
	 *       category: z.enum(['posts', 'users', 'comments']).optional()
	 *     })
	 *   }
	 * });
	 * ```
	 */
	query: PageQuery;
	/**
	 * Request headers validated by `schema.headers`.
	 *
	 * - Without `schema.headers`: `undefined`
	 * - With `schema.headers`: the validated headers, typed from the schema
	 *
	 * For raw access to headers, use `ctx.request.headers`.
	 *
	 * @example API key authentication
	 * ```typescript
	 * import { z } from 'zod';
	 *
	 * app.post('/api/webhooks', async (ctx) => {
	 *   const apiKey = ctx.headers['x-api-key'];
	 *   // apiKey is guaranteed to be a valid UUID
	 *   return ctx.json({ received: true });
	 * }, {
	 *   crossSite: 'allow-non-browser',
	 *   schema: {
	 *     headers: z.object({
	 *       'x-api-key': z.string().uuid()
	 *     })
	 *   }
	 * });
	 * ```
	 *
	 * @example Webhook signature validation
	 * ```typescript
	 * app.post('/webhooks/stripe', async (ctx) => {
	 *   const signature = ctx.headers['stripe-signature'];
	 *   // The signature covers the bytes Stripe sent, so the route declares no `schema.body`: a parsed body does not verify.
	 *   const rawBody = await ctx.request.text();
	 *   if (!verifyStripeSignature(rawBody, signature)) throw HttpError.Unauthorized();
	 *   return ctx.json({ received: true });
	 * }, {
	 *   crossSite: 'allow-non-browser',
	 *   schema: {
	 *     headers: z.object({
	 *       'stripe-signature': z.string().min(1)
	 *     })
	 *   }
	 * });
	 * ```
	 *
	 * @example Content negotiation
	 * ```typescript
	 * app.post('/api/data', async (ctx) => {
	 *   const { accept } = ctx.headers;
	 *   if (accept === 'application/xml') {
	 *     return ctx.html(toXml(data), { headers: { 'Content-Type': 'application/xml' } });
	 *   }
	 *   return ctx.json(data);
	 * }, {
	 *   schema: {
	 *     headers: z.object({
	 *       'content-type': z.literal('application/json'),
	 *       accept: z.enum(['application/json', 'application/xml']).optional()
	 *     })
	 *   }
	 * });
	 * ```
	 */
	headers?: unknown;
}

/**
 * The context a plain API middleware function receives.
 */
export interface ApiMiddlewareContext<TRequest extends Request = Request, TServer = any> extends Omit<
	ApiHandlerContext<TRequest, TServer>,
	'locals'
> {
	/**
	 * The request's locals store.
	 *
	 * @remarks
	 * A plain function may write a new key here and the later stages and the handler see it at runtime, but no type
	 * carries what it writes: they read only what a `createMiddleware` stage provides. Overwriting or deleting a key
	 * a stage provided with `next` makes this function's `next` throw, since readers are typed for that value.
	 */
	locals: Record<string, unknown>;
}

/**
 * Context available to file-route page middleware.
 *
 * Page middleware can mutate locals, short-circuit the request, and use the
 * response helpers, but final document rendering stays owned by the page route
 * execution path. The query string is not parsed for page middleware; read it from `request.url`.
 */
export interface FileRouteMiddlewareContext<TRequest extends Request = Request, TServer = any> extends Omit<
	ApiMiddlewareContext<TRequest, TServer>,
	'render' | 'renderPartial' | 'renderPartialData' | 'query'
> {}

/**
 * The `next` of a plain middleware function. Call it to continue to the next middleware or the handler.
 *
 * @remarks
 * A plain function provides no locals. To provide typed locals to later stages and the handler, make the
 * middleware with `createMiddleware`.
 */
export type MiddlewareNext = () => Promise<Response>;

/**
 * A plain middleware function for API routes.
 * Receives the request context and a next function to continue the chain.
 * Can short-circuit by returning a Response directly without calling next().
 *
 * @typeParam TRequest - Request type
 * @typeParam TServer - Server type
 *
 * @example
 * ```typescript
 * const loggingMiddleware: Middleware = async (ctx, next) => {
 *   console.log(`${ctx.request.method} ${ctx.request.url}`);
 *   return next();
 * };
 * ```
 */
export type Middleware<TRequest extends Request = Request, TServer = any> = (
	context: ApiMiddlewareContext<TRequest, TServer>,
	next: MiddlewareNext,
) => Promise<Response> | Response;

/**
 * A plain middleware function for file-based page routes.
 */
export type FileRouteMiddleware<TRequest extends Request = Request, TServer = any> = (
	context: FileRouteMiddlewareContext<TRequest, TServer>,
	next: MiddlewareNext,
) => Promise<Response> | Response;

/**
 * The request methods an `ApiHandler` answers, in the order an endpoint's `Allow` header lists them.
 */
export const API_HANDLER_METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'HEAD', 'QUERY'] as const;

export type ApiHandlerMethod = (typeof API_HANDLER_METHODS)[number];

/**
 * One failure of a request part against its schema: the message, and the path of the value inside that part.
 */
export type RequestValidationIssue = { message: string; path?: Array<string | number> };

/**
 * Answers a request that failed its route's `schema`, in place of the default HTTP 400 JSON.
 *
 * @remarks
 * It receives every issue of the part that failed. The context is the route's base context: `params`, `query` and
 * `headers` are validated before the route's middleware and the body after it, so a body failure comes with the
 * locals middleware provided and an unset `body`.
 */
export type InvalidRequestHandler<TRequest extends Request = Request, TServer = any> = (
	issues: RequestValidationIssue[],
	context: ApiHandlerContext<TRequest, TServer>,
) => Promise<Response> | Response;

export type CrossSitePolicy = false | 'allow-non-browser';

/**
 * Represents an API handler in EcoPages.
 * Defines the path, method, handler function, optional middleware, and validation schemas.
 *
 * @example Basic handler
 * ```typescript
 * app.get('/users/:id', async (ctx) => {
 *   return ctx.json({ id: ctx.params.id });
 * });
 * ```
 *
 * @example With validation
 * ```typescript
 * import { z } from 'zod';
 *
 * app.post('/posts', async (ctx) => {
 *   const { title, content } = ctx.body;
 *   return ctx.json({ success: true, title, content });
 * }, {
 *   schema: {
 *     body: z.object({
 *       title: z.string().min(3),
 *       content: z.string()
 *     })
 *   }
 * });
 * ```
 *
 * @example With a guard
 * ```typescript
 * const requireUser = createGuard(async (ctx, next) => {
 *   const user = await findUser(ctx.request.headers);
 *   if (!user) return ctx.response.status(401).json({ error: 'Unauthorized' });
 *   return next({ user });
 * });
 *
 * app.get('/protected', async (ctx) => {
 *   return ctx.json({ message: 'Secret data' });
 * }, {
 *   middleware: [requireUser]
 * });
 * ```
 *
 * @example Multiple validations
 * ```typescript
 * import { z } from 'zod';
 *
 * app.post('/api/search', async (ctx) => {
 *   const { q, page } = ctx.query;
 *   const filters = ctx.body;
 *   return ctx.json({ query: q, page, filters });
 * }, {
 *   schema: {
 *     query: z.object({ q: z.string(), page: z.string() }),
 *     body: z.object({ category: z.string().optional() })
 *   }
 * });
 * ```
 */
export interface ApiHandler<TPath extends string = string, TRequest extends Request = Request, TServer = any> {
	/**
	 * The URL pattern. `''` for a handler built without `path`, which an endpoint file exports;
	 * its Template Route gives the URL.
	 */
	path: TPath;
	method: ApiHandlerMethod;
	handler: (context: ApiHandlerContext<TRequest, TServer>) => Promise<Response> | Response;
	/** Controls origin checks for unsafe requests to this route. */
	crossSite?: CrossSitePolicy;
	/**
	 * Middleware executed before the handler. Startup warns about a route without any that takes a URL from a wildcard
	 * route with some, such as `/admin` beside `/admin/*`; `anyone` in the list says that everyone may open it.
	 */
	middleware?: MiddlewareList;
	/** Optional validation schemas for request body, query parameters, and headers */
	schema?: {
		body?: StandardSchema;
		query?: StandardSchema;
		headers?: StandardSchema;
		params?: StandardSchema;
	};
	/**
	 * Answers a request that fails `schema`. Without it the route answers HTTP 400 with the issues as JSON, which
	 * suits a JSON client; a route that serves an HTML form can redirect back with a message instead.
	 */
	onInvalid?: InvalidRequestHandler<TRequest, TServer>;
}

/**
 * Global error handler for centralized error handling across all routes.
 * Receives the error and full request context, returns a Response.
 * Falls back to default handling if the handler itself throws.
 */
export type ErrorHandler<TRequest extends Request = Request, TServer = any> = (
	error: unknown,
	context: ApiHandlerContext<TRequest, TServer>,
) => Promise<Response> | Response;

/**
 * Options for route handlers.
 *
 * @typeParam TMiddleware - The route's middleware; inferred as a tuple so the handler sees what each one adds
 * @typeParam TSchema - The route's schema; each field it declares types the matching context field
 */
export interface RouteOptions<
	TSchema extends RouteSchema = RouteSchema,
	TMiddleware extends MiddlewareList = MiddlewareList,
> {
	/** See {@link ApiHandler.middleware}. */
	middleware?: TMiddleware;
	schema?: TSchema;
	crossSite?: CrossSitePolicy;
	/** Answers a request that fails `schema`, in place of the default HTTP 400 JSON. */
	onInvalid?: InvalidRequestHandler;
}

/**
 * A middleware list: middleware made by `createMiddleware`, `createGuard` or `composeMiddleware`, and plain functions.
 *
 * @remarks
 * Declare it as a literal list or a `const` tuple, so each entry's locals are read in order. A list typed as a
 * plain array provides no locals. Put `middleware` before the handler so its locals type the handler.
 */
export type MiddlewareList = readonly ApiMiddlewareEntry[];

declare const noMiddlewareList: unique symbol;

/**
 * The list a route, group or handler infers when it declares no `middleware`.
 *
 * @remarks
 * It must stay a supertype of an inline list, so the `(ctx, next) => ...` entries of one take their parameter
 * types from it, and it must differ from `MiddlewareList`, so a list annotated `MiddlewareList` by hand folds as a
 * plain array of unknown locals instead of keeping the group's keys. The optional brand gives both: every list is
 * assignable to it, and only this type is identical to it.
 */
export type NoMiddlewareList = MiddlewareList & { readonly [noMiddlewareList]?: true };

/**
 * A context with the locals a middleware list provides, as seen by a handler or a group.
 *
 * @remarks
 * Later entries override earlier ones, and a route continues the locals of its group: the route's list folds onto
 * them, so a route entry of unknown locals leaves no group key proven either. A route that declares no list
 * infers {@link NoMiddlewareList} and keeps its group's locals.
 */
export type WithMiddlewareLocals<TContext extends { readonly locals: object }, TList extends readonly unknown[]> = Omit<
	TContext,
	'locals'
> & { readonly locals: IsNoList<TList> extends true ? TContext['locals'] : ListLocals<TList, TContext['locals']> };

type IsNoList<TList> =
	(<T>() => T extends TList ? 1 : 2) extends <T>() => T extends NoMiddlewareList ? 1 : 2 ? true : false;

export interface RouteSchema {
	body?: StandardSchema;
	query?: StandardSchema;
	headers?: StandardSchema;
	params?: StandardSchema;
}

/**
 * The context a handler receives: the base or middleware context, with each field the schema declares
 * replaced by that schema's output.
 *
 * @remarks
 * A field the schema omits keeps the type it has on `TContext`, so a schema with only `body` still
 * gives `params` as {@link PageParams}. `params` is typed only by `TSchema['params']`; the route's
 * path string never narrows it.
 */
export type RouteHandlerContext<TSchema extends RouteSchema, TContext extends ApiHandlerContext<any, any>> = Omit<
	TContext,
	RouteSchemaField
> & {
	[K in RouteSchemaField]: TSchema[K] extends StandardSchema ? InferOutput<TSchema[K]> : TContext[K];
};

/**
 * @remarks
 * Mapping over this alias instead of `keyof RouteSchema` keeps the mapped type from copying the optional
 * modifiers of {@link RouteSchema}, so each field is required and an optional schema still types its
 * output with `undefined`.
 */
type RouteSchemaField = keyof RouteSchema;

/**
 * Registers an inline route: the handler is typed from the route's `schema` and from the context every
 * one of its `middleware` adds on top of `TContext`.
 *
 * @typeParam TReturn - What the call returns, for chaining
 * @typeParam TContext - The context the route starts from: the base context, or the group's
 *
 * @remarks
 * `TRouteContext` has no inference site; passing it explicitly types a context that the route's
 * middleware list does not declare.
 */
export type RouteMethod<
	TReturn,
	TRequest extends Request = Request,
	TServer = any,
	TContext extends ApiHandlerContext<TRequest, TServer> = ApiHandlerContext<TRequest, TServer>,
> = <
	TSchema extends RouteSchema = RouteSchema,
	TRouteContext extends TContext = TContext,
	const TMiddleware extends MiddlewareList = NoMiddlewareList,
>(
	path: string,
	handler: (
		context: RouteHandlerContext<TSchema, WithMiddlewareLocals<TRouteContext, TMiddleware>>,
	) => Promise<Response> | Response,
	options?: RouteOptions<TSchema, TMiddleware>,
) => TReturn;

/**
 * Builder for defining routes within a group, one method per HTTP method.
 * Provides chainable methods for registering routes with shared prefix and middleware.
 *
 * @typeParam TRequest - The request type
 * @typeParam TServer - The server type
 * @typeParam TContext - Extended context type from group middleware
 *
 * @remarks `query` registers the HTTP QUERY method, not a handler for `ctx.query`.
 */
export type RouteGroupBuilder<
	TRequest extends Request = Request,
	TServer = any,
	TContext extends ApiHandlerContext<TRequest, TServer> = ApiHandlerContext<TRequest, TServer>,
> = {
	[M in ApiHandler['method'] as Lowercase<M>]: RouteMethod<
		RouteGroupBuilder<TRequest, TServer, TContext>,
		TRequest,
		TServer,
		TContext
	>;
};

/**
 * A function that dynamically imports a view module.
 * Used by `app.static()` and the HTML error-page helpers (`app.notFound()`,
 * `app.forbidden()`, `app.serverError()`, `app.errorPage()`, …). Production emit
 * reads `filePath` so the view joins `dist/server/`. Development compiles from
 * source so an edit reloads it.
 */
export type ViewLoader<P = any> = (() => Promise<{ default: EcoPageComponent<P> }>) & {
	/** Absolute source path of the imported view. */
	filePath?: string;
};

/**
 * Represents a static route registered via app.static().
 * Uses a loader function to enable HMR in development mode.
 */
export interface StaticRoute<P = any> {
	path: string;
	loader: ViewLoader<P>;
}

/** The loader of an error page view, which may ignore the {@link ErrorPageTemplateProps} it is given. */
export type ErrorPageLoader = ViewLoader<ErrorPageTemplateProps> | ViewLoader<Partial<ErrorPageTemplateProps>>;

/**
 * Lazy view loaders registered through `app.errorPage()` and the named
 * `app.badRequest()` / `app.unauthorized()` / `app.forbidden()` /
 * `app.notFound()` / `app.conflict()` / `app.serverError()` helpers.
 */
export type ErrorPageLoaders = {
	badRequest?: ErrorPageLoader;
	unauthorized?: ErrorPageLoader;
	forbidden?: ErrorPageLoader;
	notFound?: ErrorPageLoader;
	conflict?: ErrorPageLoader;
	serverError?: ErrorPageLoader;
};
