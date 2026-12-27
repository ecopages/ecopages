import { contentHash } from '../../utils/content-hash.ts';
import { path } from '@ecopages/file-system/path';

import { fileSystem } from '@ecopages/file-system';
import { RESOLVED_ASSETS_VENDORS_DIR } from '../../constants.ts';
import { resolveAppBuildPlugins, warnUndeliverableStylesheet } from '../../build/runtime/build-request-policy.ts';
import type { EcoBuildPlugin } from '../../build/contracts/build-types.ts';
import type {
	BuildFailure,
	BuildResult,
	UndeliverableStylesheetImport,
} from '../../build/contracts/build-contracts.ts';
import { publishedEcopagesPackageIdentityOf } from '../../utils/ecopages-packages.ts';
import { fileFromRolldownModuleId } from '../../build/rolldown/rolldown-module-id.ts';
import { forgetPackageReach } from '../../plugins/package-reach.ts';
import {
	clearBarePackageResolverCaches,
	resolveBarePackageBrowserEntry,
} from '../../plugins/tsconfig-import-resolver.ts';
import { displayAppFile } from '../../utils/denied-browser-files.ts';
import { toInstalledModuleSpecifier, toPackageRootSpecifier } from '../../plugins/package-specifier.ts';
import { BrowserBundleService } from '../../assets/browser-bundle.service.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { formatBuildLog } from '../../build/build-log.ts';
import { appLogger } from '../../global/app-logger.ts';
import { escapeRegExp } from '../../utils/regex-escaping.ts';
import {
	createVendorPinPlugin,
	PIN_ENTRY_NAME,
	PIN_SPECIFIER,
	RUNTIME_PIN_ENTRY_NAME,
	RUNTIME_PIN_SPECIFIER,
} from './dev-transform-vendor-pin.ts';
import { GRAPH_VERSION_PARAM, stripModuleUrlQuery } from '../../hmr/hmr-asset-paths.ts';
import { GRAPH_VERSION_TOKEN, stampVendorOutput } from './dev-transform-vendor-stamp.ts';
import { createOutdatedGraphResponse, createVendorResponse } from './dev-transform-vendor-response.ts';
import { DevState } from './dev-state.ts';
import type { VendorImport } from './dev-transform-import-rewriter.ts';
import type { DevTransformVendorEntries, VendorSnapshot } from '../../types/dev-transform-types.ts';
import { isDevToolbarEnabled } from '../../dev-toolbar/dev-toolbar-config.ts';
import { resolveConfiguredDevToolbarClient } from '../../dev-toolbar/dev-toolbar-package.ts';

const BROWSER_FIRST_VENDOR_CONDITIONS = ['browser', 'module', 'import', 'default'] as const;
const MODULE_FIRST_VENDOR_CONDITIONS = ['module', 'import', 'default'] as const;
const BROWSER_NODE_BUILTIN_GUARD_MARKER = '[browser-build] Node builtin';
const VENDOR_GRAPH_QUIET_PERIOD_MS = 50;
/** The longest a scheduled build waits for its quiet period, so a steady stream of requests cannot postpone it for ever. */
const VENDOR_GRAPH_MAX_BATCH_WAIT_MS = 500;
const VENDOR_GRAPH_RETRY_BACKOFF_MS = 2_000;
/**
 * How long resets may keep discarding vendor builds before a request that waits for one is refused.
 *
 * @remarks
 * A reset during a build hands its waiters the build scheduled in its place, so a package manager that writes in
 * bursts could otherwise hold a request for as long as it writes; see {@link VendorGraphUnsettledError}.
 */
const VENDOR_GRAPH_SETTLE_BOUND_MS = 5_000;
/** How many times a specifier resolves again after an install moved it while its build ran. */
const VENDOR_RESOLVE_ROUNDS = 3;
const VENDOR_ENTRIES_FILE = 'dev-vendor-entries.json';
/**
 * The format of the persisted entries file.
 *
 * @remarks
 * A file of another version is ignored, so a cache an older dev server wrote, with entries it should never have
 * recorded such as a Page's server-only imports, cannot seed failing builds on every start.
 */
const VENDOR_ENTRIES_VERSION = 3;

/** The bare subpaths of `@ecopages/core` that browser code imports, which core declares so generated modules reach them. */
const CORE_BROWSER_SPECIFIERS = [
	'@ecopages/core',
	'@ecopages/core/client',
	'@ecopages/core/dev-client',
	'@ecopages/core/errors',
	'@ecopages/core/global-injector-bootstrap',
	'@ecopages/core/hmr/client/hmr-runtime',
	'@ecopages/core/internal/client',
] as const;

type VendorGraphKey = 'browser-first' | 'module-first';

/** A bare specifier, or the path of an installed package's file, and the directory an importer resolved it from. */
type VendorEntrySource = {
	specifier: string;
	resolveDir: string;
};

/** One known dependency entry: the package file it resolves to, and every specifier and directory that reached it. */
type VendorEntry = {
	/** The first specifier that reached the file; it names the URL. */
	specifier: string;
	entryPath: string;
	url: string;
	sources: VendorEntrySource[];
};

/** A stylesheet import no Page was known to deliver, with the warning for it. */
type UndeliverableImport = UndeliverableStylesheetImport & { error: Error };

/** The result of one build of a vendor graph. */
type VendorGraphBuild = {
	/** The registry generation the build started in; a build of an older generation is only a fallback. */
	generation: number;
	entryPaths: ReadonlySet<string>;
	/** Output contents keyed by served URL: entries and shared chunks. */
	outputs: ReadonlyMap<string, string>;
	/** Entry paths whose module is CommonJS, so their output has only a default export. */
	commonJsEntryPaths: ReadonlySet<string>;
	/** The error served for each entry that has no output in this build. */
	errors: ReadonlyMap<string, Error>;
	/** Entries that failed alone while others built; they stay out of later builds of the generation. */
	failed: ReadonlyMap<string, Error>;
	/** The stylesheet imports of each entry's modules that no Page was known to deliver when the build ended. */
	undeliverable: ReadonlyMap<string, readonly UndeliverableImport[]>;
	/** When the graph failed as a whole; set only on a build that kept the last good outputs. */
	failedAt?: number;
};

type ScheduledVendorGraphBuild = {
	promise: Promise<VendorGraphBuild>;
	resolve: (build: VendorGraphBuild | PromiseLike<VendorGraphBuild>) => void;
	timer: ReturnType<typeof setTimeout>;
	/** When the build was first scheduled, by the registry's clock. */
	scheduledAt: number;
};

type RunningVendorGraphBuild = {
	generation: number;
	entryPaths: ReadonlySet<string>;
	promise: Promise<VendorGraphBuild>;
};

/**
 * Every known dependency entry that is built with one list of resolve conditions.
 *
 * @remarks
 * `@ecopages/core` resolves browser-first so its browser entry wins over its Node entry, while other packages
 * resolve module-first, as they always have. Rolldown takes one condition list per build, so each list gets its
 * own graph. Inside one graph a module has exactly one chunk. A module-first package's `@ecopages/core` imports
 * point at core's browser-first entries, so core loads once; any other package that both graphs reach loads once
 * per graph.
 */
type VendorGraph = {
	key: VendorGraphKey;
	conditions: readonly string[];
	entries: Map<string, VendorEntry>;
	/** Entries that failed alone in this generation; they stay out of later builds until {@link DevTransformVendorRegistry.invalidateAll}. */
	failed: Map<string, Error>;
	/** When each entry of {@link VendorGraph.failed} was recorded, by the registry's clock. */
	failedAt: Map<string, number>;
	/** The last committed build; after {@link DevTransformVendorRegistry.invalidateAll} it only backs a failed rebuild. */
	current?: VendorGraphBuild;
	scheduled?: ScheduledVendorGraphBuild;
	running?: RunningVendorGraphBuild;
	/** Serializes the builds of the graph. */
	queue: Promise<void>;
	/** The files of {@link VendorGraph.current}, ready to serve at the current graph version; see {@link DevTransformVendorRegistry.stampServed}. */
	served: Map<string, ServedOutput>;
};

type PersistedVendorEntries = {
	version: typeof VENDOR_ENTRIES_VERSION;
	entries: { specifier: string; resolveDir: string; conditions: VendorGraphKey }[];
};

/** A vendor output as served: its bytes after {@link stampVendorOutput} named the graph version, and their `ETag`. */
type ServedOutput = { source: string; version: string; content: string; etag: string };

type VendorOutputLookup = { graph: VendorGraph; url: string } | { error: Error } | null;

const BROWSER_FIRST_PACKAGE = '@ecopages/core';
const BROWSER_FIRST_SPECIFIER = new RegExp(`^${escapeRegExp(BROWSER_FIRST_PACKAGE)}(?:/|$)`, 'u');
const CORE_PACKAGE = publishedEcopagesPackageIdentityOf(path.fromFileUrl(import.meta.url));

/**
 * The error of a wait for a vendor build that resets kept discarding for longer than the bound.
 *
 * @remarks
 * The server does not wait for the graph to settle: a vendor or module request is refused with `409`, and a document
 * with the stale document, and the page recovers within its reload budget once the graph has settled.
 */
export class VendorGraphUnsettledError extends Error {
	constructor() {
		super(
			`[dev-transform] Resets kept discarding the vendor build for longer than ${VENDOR_GRAPH_SETTLE_BOUND_MS} ms, so the request that waited for it was refused.`,
		);
		this.name = 'VendorGraphUnsettledError';
	}
}

/** A bare specifier as it is, and the path of an installed package's file from its package name on. */
function nameEntry(specifier: string): string {
	return path.isAbsolute(specifier) ? (toInstalledModuleSpecifier(specifier) ?? specifier) : specifier;
}

function getVendorGraphKey(specifier: string): VendorGraphKey {
	return toPackageRootSpecifier(nameEntry(specifier)) === BROWSER_FIRST_PACKAGE ? 'browser-first' : 'module-first';
}

export type DevTransformVendorRegistryOptions = {
	appConfig: EcoPagesAppConfig;
	/**
	 * The dev state the registry shares with the module graph; a registry made without one keeps its own.
	 *
	 * @remarks
	 * A build belongs to the state's last reset, an install change or an Integration setup, and is committed only if
	 * no reset happened while it ran. File edits do not touch vendors, so they do not discard a vendor build.
	 */
	state?: DevState;
	resolveVendorBundlePlugins?: () => Promise<readonly EcoBuildPlugin[]>;
	/**
	 * Called when a vendor graph rebuild changes or drops a file of the previous build, which moves
	 * {@link DevTransformVendorRegistry.graphVersion}.
	 *
	 * @remarks
	 * A page that keeps the old chunks and loads new ones could hold two copies of one module, so the caller
	 * reloads connected pages.
	 */
	onVendorGraphChange?: () => void;
	/**
	 * The clock the retry cooldown of a failed build reads, in milliseconds.
	 *
	 * @remarks
	 * A test moves it past the cooldown instead of waiting for it.
	 */
	now?: () => number;
};

/**
 * Prebundles imports of installed packages into process-local `/assets/vendors/*` files, one code-split Rolldown build per
 * vendor graph.
 *
 * @remarks
 * Every known dependency entry is an entry of one build, so a file shared by two entries of a package, a package
 * shared by two packages, and a CommonJS module required by two packages each become one shared chunk with one
 * URL. Entry URLs are `<label>.<hash of the entry path>.js` and stay the same across rebuilds, so app modules
 * that embed them stay valid; chunks are content-hashed and imported relatively from the same directory.
 *
 * A new entry rebuilds its graph after a short quiet period, which collects the bare imports of one page load
 * into one build. The known entries are written to the app's `workDir` after each build and seed the next dev
 * process, which builds the full graph before its first response. Bundle contents stay in memory.
 *
 * A build that fails as a whole, rather than for some of its entries, keeps the previous build's outputs, so a
 * transient failure such as one during a package install leaves working vendors serving.
 */
export class DevTransformVendorRegistry {
	private readonly appConfig: EcoPagesAppConfig;
	private readonly browserBundleService: BrowserBundleService;
	private readonly resolveVendorBundlePlugins?: () => Promise<readonly EcoBuildPlugin[]>;
	private readonly onVendorGraphChange?: () => void;
	private readonly now: () => number;
	private readonly graphs = new Map<VendorGraphKey, VendorGraph>();
	private readonly entriesByUrl = new Map<string, { graph: VendorGraph; entry: VendorEntry }>();
	/** The URL of every entry this registry made, held now or not; see {@link isRetiredEntryUrl}. */
	private readonly mintedEntryUrls = new Set<string>();
	private readonly state: DevState;
	private readonly warnedPackageCopies = new Set<string>();
	/** What {@link getSourceFailure} answered since the last commit or reset, which are what can change it. */
	private readonly sourceFailures = new Map<string, string | undefined>();
	private packageRoots = new Map<string, string>();
	private toolbarEntryPath: string | undefined;
	private toolbarGraph: VendorGraph | undefined;
	/** Why the toolbar is unavailable from the moment conflicting roots commit until its rebuild decides. */
	private toolbarSuspension: Error | undefined;
	/** The package roots the last passing toolbar build reached; they are never merged into {@link packageRoots}. */
	private toolbarRoots = new Map<string, string>();
	private persistedContents?: string;
	/** When the first build that a reset discarded since the last commit was found discarded; see {@link outlastsSettleBound}. */
	private unsettledSince: number | undefined;
	/** Identifies this registry's process, so a version from another dev process never equals one of this. */
	private readonly instanceId = contentHash(`${process.pid}:${Date.now()}:${Math.random()}`, 8);
	private graphChanges = 0;

	/**
	 * The version of the vendor files a page loads: it changes whenever a committed build changes or drops a file an
	 * earlier build held.
	 *
	 * @remarks
	 * A page carries the version it was rendered at. A page whose version is not the current one may hold files of an
	 * earlier build, and loading a file of the current build beside them could load a module twice, so the HMR client
	 * reloads such a page on connect and the routers make a full navigation to a page of another version. A build
	 * that only adds entries leaves every held file as it was and keeps the version.
	 */
	get graphVersion(): string {
		return `${this.instanceId}.${this.graphChanges}`;
	}

	/**
	 * The state of the vendor graph a URL is taken at: its version and the reset generation of its builds.
	 *
	 * @remarks
	 * A reset, an install or an Integration's setup, discards the entries and builds a URL was resolved from before the
	 * version moves, so the version alone cannot tell that a URL is still held.
	 */
	get snapshot(): VendorSnapshot {
		return { version: this.graphVersion, reset: this.generation };
	}

	/** Whether the graph is in the state `snapshot` was taken at. */
	isCurrentSnapshot(snapshot: VendorSnapshot): boolean {
		return snapshot.version === this.graphVersion && snapshot.reset === this.generation;
	}

	constructor(options: DevTransformVendorRegistryOptions) {
		this.appConfig = options.appConfig;
		this.browserBundleService = new BrowserBundleService(options.appConfig);
		this.resolveVendorBundlePlugins = options.resolveVendorBundlePlugins;
		this.onVendorGraphChange = options.onVendorGraphChange;
		this.now = options.now ?? (() => Date.now());
		this.state = options.state ?? new DevState();
		this.graphs.set('browser-first', createVendorGraph('browser-first', BROWSER_FIRST_VENDOR_CONDITIONS));
		this.graphs.set('module-first', createVendorGraph('module-first', MODULE_FIRST_VENDOR_CONDITIONS));
		this.seedPersistedEntries();
		this.addKnownEntries({
			resolveFrom: path.fromFileUrl(new URL('.', import.meta.url)),
			specifiers: CORE_BROWSER_SPECIFIERS,
		});
		this.registerToolbar();
	}

	/**
	 * Registers the configured Dev Toolbar entry and gives it the toolbar role, which it keeps when an install moves it.
	 */
	private registerToolbar(): void {
		if (!isDevToolbarEnabled(this.appConfig, { watch: true })) return;
		const client = resolveConfiguredDevToolbarClient(this.appConfig);
		if (!client) return;
		const resolveDir = resolveDirectory(client.resolveFrom);
		const resolved = resolveBarePackageBrowserEntry(this.appConfig.rootDir, client.specifier, resolveDir);
		if (!resolved) return;
		const { graph, entry } = this.addEntry(client.specifier, resolveDir, resolved.path);
		this.toolbarEntryPath = entry.entryPath;
		this.toolbarGraph = graph;
	}

	/**
	 * Returns the stable vendor URL of a bare specifier once a build of its graph that contains it finished.
	 *
	 * @param importer - The importing module's path; defaults to a module at the app root.
	 *
	 * @remarks
	 * Rejects with the prebundle error when the entry failed to build.
	 */
	async resolveVendorUrl(specifier: string, importer?: string): Promise<string> {
		const resolveDir = importer ? resolveImporterDir(importer) : this.rootResolveDir;
		return (await this.resolveVendorEntry(specifier, resolveDir)).url;
	}

	/**
	 * Returns the vendor URL of a bare specifier imported by `importer`, and whether that build found its module to
	 * be CommonJS.
	 *
	 * @remarks
	 * The specifier resolves from the importer's directory, as Node and the production bundle resolve it, so a
	 * dependency that only the importing package declares resolves under a strict install, and two importers that
	 * reach two installed versions of one package get two entries. Importers that resolve it to the same file share
	 * one entry and one URL.
	 *
	 * A CommonJS entry is served with `module.exports` as its default export and no named exports, so the import
	 * rewriter reads named imports of it from the default export.
	 *
	 * An import whose entry the graph does not hold, because no crawl reached it or its resolution changed since,
	 * adds the entry and rebuilds the graph; the byte comparison with the previous build decides whether open pages reload.
	 */
	resolveVendorImport(specifier: string, importer: string): Promise<VendorImport> {
		return this.resolveVendorEntry(specifier, resolveImporterDir(importer));
	}

	/**
	 * @remarks
	 * The specifier resolves again once the build it waited for is in: an install during the wait can move it to
	 * another file, whose entry has another URL, and the URL returned must be one the committed build holds. The
	 * resolution settles within a few rounds, or the install is still changing it and the call fails.
	 */
	private async resolveVendorEntry(specifier: string, resolveDir: string): Promise<VendorImport> {
		for (let round = 0; round < VENDOR_RESOLVE_ROUNDS; round += 1) {
			const entryPath = this.resolvePackageEntry(specifier, resolveDir);
			const { graph, entry } = this.addEntry(specifier, resolveDir, entryPath);
			this.releaseDueFailure(graph, entry.entryPath);
			const build = await this.waitForBuildContaining(graph, entry.entryPath);
			if (this.resolvePackageEntry(specifier, resolveDir) !== entryPath) continue;
			const error = build.errors.get(entry.entryPath);
			if (error) {
				throw error;
			}
			return { url: entry.url, commonJs: build.commonJsEntryPaths.has(entry.entryPath) };
		}
		throw new Error(
			`[dev-transform] "${specifier}" kept resolving to another file from ${resolveDir} while its vendor graph built`,
		);
	}

	/**
	 * @remarks
	 * A request for a known entry whose graph is still building, or was invalidated, waits for a build that
	 * contains it. A chunk is only requested by a file that a finished build served, and a rebuild that changes a
	 * file of the previous build reports a graph change, so a chunk request does not wait. Responses carry `no-cache` and a
	 * content `ETag`, so browsers revalidate each load and get `304` while `ifNoneMatch` still matches the
	 * in-memory output.
	 */
	async tryHandleVendorRequest(
		pathname: string,
		ifNoneMatch?: string | null,
		requestedVersion?: string | null,
	): Promise<Response | null> {
		if (!this.isVendorRequestPath(pathname)) {
			return null;
		}

		if (requestedVersion != null && requestedVersion !== this.graphVersion) {
			return createOutdatedGraphResponse();
		}

		try {
			return await this.serveVendorOutput(pathname, ifNoneMatch);
		} catch (error) {
			if (error instanceof VendorGraphUnsettledError) return createOutdatedGraphResponse();
			throw error;
		}
	}

	/** Whether `pathname` is under the vendor directory, whether or not a build holds a file at it. */
	isVendorRequestPath(pathname: string): boolean {
		return pathname.startsWith(`/${RESOLVED_ASSETS_VENDORS_DIR}/`);
	}

	/**
	 * @remarks
	 * The bytes come from the graph's {@link VendorGraph.served}, stamped once when the build committed, so a response
	 * is a lookup and its `ETag` is the one the bytes had when they were stamped. The caller refuses the response
	 * when the graph version moved while it waited.
	 */
	private async serveVendorOutput(pathname: string, ifNoneMatch?: string | null): Promise<Response | null> {
		const suspended = this.createSuspendedToolbarResponse(pathname);
		if (suspended) return suspended;

		const found = await this.findOutput(pathname);
		if (!found) {
			return null;
		}

		const suspendedAfter = this.createSuspendedToolbarResponse(pathname);
		if (suspendedAfter) return suspendedAfter;

		if ('error' in found) {
			return new Response(found.error.message, {
				status: 500,
				headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' },
			});
		}

		const output = found.graph.served.get(found.url);
		if (!output) return null;
		this.warnUndeliverable(found.graph, pathname);
		return createVendorResponse(found.url, output.content, output.etag, ifNoneMatch);
	}

	/**
	 * Warns about the stylesheets that the modules of the entry at `url` import and no Page delivers.
	 *
	 * @remarks
	 * The graph is built before any Page is compiled, so its build cannot tell. A browser asks for an entry after the
	 * Page or script that imports it was compiled, and by then a Page that delivers the stylesheet is known.
	 */
	private warnUndeliverable(graph: VendorGraph, url: string): void {
		const entryPath = this.entriesByUrl.get(url)?.entry.entryPath;
		if (entryPath === undefined) return;
		for (const { error, reachesPage } of graph.current?.undeliverable.get(entryPath) ?? []) {
			if (!reachesPage()) warnUndeliverableStylesheet(this.appConfig, error);
		}
	}

	/** The `500` the Dev Toolbar entry answers from the moment conflicting roots commit until its rebuild decides. */
	private createSuspendedToolbarResponse(pathname: string): Response | undefined {
		if (!this.toolbarSuspension || !this.isToolbarEntryUrl(pathname)) return undefined;
		return new Response(this.toolbarSuspension.message, {
			status: 500,
			headers: { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' },
		});
	}

	/**
	 * The error of the entry served at `url` in the latest committed build of its graph, when that build left the
	 * entry out and still belongs to the current generation.
	 *
	 * @remarks
	 * Read live, so it follows the graph: an entry can build at startup and fail in a later build, such as the
	 * Dev Toolbar when an app entry reaches another copy of a package.
	 */
	getEntryFailure(url: string): Error | undefined {
		const known = this.entriesByUrl.get(url);
		if (known && known.entry.entryPath === this.toolbarEntryPath && this.toolbarSuspension) {
			return this.toolbarSuspension;
		}
		return known && this.currentBuild(known.graph)?.errors.get(known.entry.entryPath);
	}

	/**
	 * Why a module cannot import `specifier` from `resolveDir` now: the package does not resolve, or the latest build
	 * of its graph left it out. `undefined` when it can, or when no build has held it yet.
	 */
	getSourceFailure({ specifier, resolveDir }: { specifier: string; resolveDir: string }): string | undefined {
		const key = `${specifier}\0${resolveDir}`;
		if (this.sourceFailures.has(key)) return this.sourceFailures.get(key);
		const resolved = resolveBarePackageBrowserEntry(this.appConfig.rootDir, specifier, resolveDir);
		const failure = resolved
			? this.currentBuild(this.requireGraph(getVendorGraphKey(specifier)))?.errors.get(resolved.path)?.message
			: unresolvedEntryMessage(this.appConfig.rootDir, specifier, resolveDir);
		this.sourceFailures.set(key, failure);
		return failure;
	}

	/**
	 * Lets the packages of `sources` that failed alone into the next build once their cooldown has passed.
	 *
	 * @remarks
	 * A request for a module that serves its last good code calls it, since that code no longer imports the package
	 * whose resolution would; see {@link releaseDueFailure}.
	 */
	releaseDueFailures(sources: readonly { specifier: string; resolveDir: string }[]): void {
		for (const { specifier, resolveDir } of sources) {
			const resolved = resolveBarePackageBrowserEntry(this.appConfig.rootDir, specifier, resolveDir);
			if (resolved) this.releaseDueFailure(this.requireGraph(getVendorGraphKey(specifier)), resolved.path);
		}
	}

	/** The vendor URL of the Dev Toolbar entry now, which follows the entry when an install moves it. */
	getToolbarUrl(): string | undefined {
		const graph = this.toolbarGraph;
		const entry = graph && this.toolbarEntryPath ? graph.entries.get(this.toolbarEntryPath) : undefined;
		return entry?.url;
	}

	/**
	 * Whether `url` is a file of the vendor builds, an entry or a chunk.
	 *
	 * @remarks
	 * A retired entry URL is not one, although the previous build still holds its output until the rebuild commits: a
	 * document that names it would load an entry no build of the current state holds; see {@link isRetiredEntryUrl}.
	 */
	isOutputUrl(url: string): boolean {
		return this.entriesByUrl.has(url) || (!this.isRetiredEntryUrl(url) && this.hasBuiltOutput(url));
	}

	private hasBuiltOutput(url: string): boolean {
		return [...this.graphs.values()].some((graph) => graph.current?.outputs.has(url));
	}

	/**
	 * Whether `url` is the URL of an entry this registry made that it no longer holds, such as the entry of a package an
	 * install moved to another file.
	 *
	 * @remarks
	 * A file under the vendor directory that no entry named, such as a script an Integration bundled in the `dist`
	 * output, is not retired: the registry never served it.
	 */
	isRetiredEntryUrl(url: string): boolean {
		return this.mintedEntryUrls.has(url) && !this.entriesByUrl.has(url);
	}

	isToolbarEntryUrl(url: string): boolean {
		const known = this.entriesByUrl.get(url);
		return known !== undefined && known.entry.entryPath === this.toolbarEntryPath;
	}

	/**
	 * Adds the entries of bare specifiers that modules are known to import, without building.
	 *
	 * @param resolveFrom - A directory inside the package that declares them, which they resolve from.
	 *
	 * @remarks
	 * Generated modules such as hydration bootstraps import their packages one request after another. Knowing
	 * them up front puts them all in the first build of their graph, so a later build does not move a module a
	 * browser already loaded into a new shared chunk and reload the page. A specifier that does not resolve is
	 * skipped.
	 */
	addKnownEntries({ resolveFrom, specifiers }: DevTransformVendorEntries): void {
		const resolveDir = resolveDirectory(resolveFrom);
		for (const specifier of specifiers) {
			const resolved = resolveBarePackageBrowserEntry(this.appConfig.rootDir, specifier, resolveDir);
			if (resolved) this.addEntry(specifier, resolveDir, resolved.path);
		}
	}

	/**
	 * Adds the bare-import sources the startup crawl found, without building.
	 *
	 * @remarks
	 * Each source carries the directory its importer resolved it from, as the persisted entries file stores
	 * them. A specifier that does not resolve from its directory is skipped; the module answers its own error
	 * when the browser requests it.
	 */
	addEntrySources(sources: readonly { specifier: string; resolveDir: string }[]): void {
		this.addResolvedSources(sources);
	}

	/**
	 * Adds the bare-import sources a crawl found and resolves once a build of each graph holds all of them.
	 *
	 * @remarks
	 * A graph whose current build already holds every entry does not build again, so a crawl of a page seen before
	 * costs no build. New entries of concurrent crawls join the same build through the quiet period of
	 * {@link scheduleBuild}. A specifier that does not resolve is skipped; the module answers its own error when the
	 * browser requests it.
	 *
	 * The crawl only warms the graph, so it also resolves when resets kept discarding the build past the bound: a
	 * render goes on, and a request that needs a file of the graph is refused on its own wait.
	 */
	async buildEntrySources(sources: readonly { specifier: string; resolveDir: string }[]): Promise<void> {
		try {
			await Promise.all(
				this.addResolvedSources(sources).map(({ graph, entry }) =>
					this.waitForBuildContaining(graph, entry.entryPath),
				),
			);
		} catch (error) {
			if (!(error instanceof VendorGraphUnsettledError)) throw error;
		}
	}

	private addResolvedSources(
		sources: readonly { specifier: string; resolveDir: string }[],
	): { graph: VendorGraph; entry: VendorEntry }[] {
		const added: { graph: VendorGraph; entry: VendorEntry }[] = [];
		for (const { specifier, resolveDir } of sources) {
			const resolved = resolveBarePackageBrowserEntry(this.appConfig.rootDir, specifier, resolveDir);
			if (resolved) added.push(this.addEntry(specifier, resolveDir, resolved.path));
		}
		return added;
	}

	/**
	 * Builds every graph that has entries and resolves when each finished.
	 *
	 * @remarks
	 * The dev server runs this before it answers, so the first response is served from the complete graph
	 * instead of scheduling one. A graph without entries does not build.
	 */
	async prebuildGraphs(): Promise<void> {
		await Promise.all(
			[...this.graphs.values()]
				.filter((graph) => graph.entries.size > 0)
				.map((graph) => this.scheduleBuild(graph)),
		);
	}

	/**
	 * Rebuilds every graph on its next request and resolves each known specifier again, keeping the known
	 * entries.
	 *
	 * @remarks
	 * It resets the dev state, so a build that started before this call is neither kept nor handed to a waiter. The last build is kept
	 * only as the fallback of a rebuild that fails as a whole. Each specifier resolves again from every directory
	 * that reached its entry, so after a package upgrade each importer moves to the file it now reaches; an entry
	 * that no source resolves any more is kept as it was. A source whose directory no longer exists, such as a
	 * deleted workspace package, is dropped, and so is one that names a file by a path the upgrade removed. An entry
	 * left without sources goes with it.
	 */
	invalidateAll(): void {
		this.state.reset();
		clearBarePackageResolverCaches();
		forgetPackageReach('all');
		this.sourceFailures.clear();
		this.packageRoots.clear();
		this.toolbarRoots = new Map();
		this.toolbarSuspension = undefined;
		const toolbarEntryPath = this.toolbarEntryPath;
		for (const graph of this.graphs.values()) {
			graph.failed.clear();
			graph.failedAt.clear();
			const previous = [...graph.entries.values()].filter((entry) => entry.entryPath !== toolbarEntryPath);
			for (const entry of graph.entries.values()) {
				if (entry.entryPath === toolbarEntryPath) this.entriesByUrl.delete(entry.url);
			}
			graph.entries.clear();
			for (const entry of previous) this.entriesByUrl.delete(entry.url);
			for (const entry of previous) {
				const sources = entry.sources.filter(
					({ specifier, resolveDir }) =>
						fileSystem.exists(resolveDir) && (!path.isAbsolute(specifier) || fileSystem.exists(specifier)),
				);
				if (sources.length === 0) continue;
				let reached = false;
				for (const source of sources) {
					const resolved = resolveBarePackageBrowserEntry(
						this.appConfig.rootDir,
						source.specifier,
						source.resolveDir,
					);
					if (!resolved) continue;
					this.addEntry(source.specifier, source.resolveDir, resolved.path);
					reached = true;
				}
				if (!reached && !graph.entries.has(entry.entryPath)) {
					entry.sources = sources;
					graph.entries.set(entry.entryPath, entry);
					this.entriesByUrl.set(entry.url, { graph, entry });
					this.mintedEntryUrls.add(entry.url);
				}
			}
		}
		this.toolbarEntryPath = undefined;
		this.toolbarGraph = undefined;
		this.registerToolbar();
	}

	/**
	 * @remarks
	 * Entries are keyed by the resolved file, so importers that reach one file share its entry and URL; the first
	 * specifier names the URL, and every specifier and directory pair is kept as a source of the entry.
	 */
	private addEntry(
		specifier: string,
		resolveDir: string,
		entryPath: string,
	): { graph: VendorGraph; entry: VendorEntry } {
		const graph = this.requireGraph(getVendorGraphKey(specifier));
		const existing = graph.entries.get(entryPath);
		if (existing) {
			if (
				!existing.sources.some((source) => source.specifier === specifier && source.resolveDir === resolveDir)
			) {
				existing.sources.push({ specifier, resolveDir });
			}
			return { graph, entry: existing };
		}

		const entry: VendorEntry = {
			specifier,
			entryPath,
			url: `/${RESOLVED_ASSETS_VENDORS_DIR}/${sanitizeSpecifierForFileName(specifier)}.${contentHash(entryPath, 8)}.js`,
			sources: [{ specifier, resolveDir }],
		};
		graph.entries.set(entryPath, entry);
		this.entriesByUrl.set(entry.url, { graph, entry });
		this.mintedEntryUrls.add(entry.url);
		if (!publishedEcopagesPackageIdentityOf(entryPath)) this.warnOnDuplicatePackageCopies(specifier);
		return { graph, entry };
	}

	/**
	 * Warns when the package of `specifier` is reached in more than one installed copy.
	 *
	 * @remarks
	 * Each copy is its own vendor entry and loads as its own module, as in the production build. That is right for
	 * two versions an app means to have, but an accidental second copy of a package such as React, from a pnpm peer
	 * variant or a workspace package with its own install, otherwise surfaces only as a confusing runtime error.
	 * The warning names each copy's directory and the directories of the modules that import it, once per set of
	 * copies.
	 */
	private warnOnDuplicatePackageCopies(specifier: string): void {
		const packageName = toPackageRootSpecifier(nameEntry(specifier));
		const copies = new Map<string, Set<string>>();
		for (const graph of this.graphs.values()) {
			for (const entry of graph.entries.values()) {
				if (toPackageRootSpecifier(nameEntry(entry.specifier)) !== packageName) continue;
				const packageDir = findPackageDir(entry.entryPath, packageName);
				const importers = copies.get(packageDir) ?? new Set<string>();
				for (const source of entry.sources) importers.add(source.resolveDir);
				copies.set(packageDir, importers);
			}
		}
		if (copies.size < 2) return;
		const key = `${packageName}\0${[...copies.keys()].sort().join('\0')}`;
		if (this.warnedPackageCopies.has(key)) return;
		this.warnedPackageCopies.add(key);
		const lines = [...copies].map(
			([packageDir, importers]) => `  ${packageDir}\n    imported from ${[...importers].join(', ')}`,
		);
		appLogger.warn(
			`[dev-transform] Package "${packageName}" resolves to ${copies.size} installed copies, and each loads as its own module:\n${lines.join('\n')}`,
		);
	}

	private requireGraph(key: VendorGraphKey): VendorGraph {
		const graph = this.graphs.get(key);
		if (!graph) {
			throw new Error(`[dev-transform] Unknown vendor graph ${key}`);
		}
		return graph;
	}

	/**
	 * @remarks
	 * A build that a reset discarded is followed by the build scheduled in its place until the resets have kept
	 * discarding builds for longer than the bound; the wait is then refused with a {@link VendorGraphUnsettledError}.
	 */
	private waitForBuildContaining(graph: VendorGraph, entryPath: string): Promise<VendorGraphBuild> {
		const current = this.currentBuild(graph);
		if (current?.entryPaths.has(entryPath) && !this.isRetryDue(graph, current, entryPath)) {
			return Promise.resolve(current);
		}
		const running = graph.running;
		const pending =
			running?.generation === this.generation && running.entryPaths.has(entryPath)
				? running.promise
				: this.scheduleBuild(graph);
		return pending.then((build) => {
			if (build.generation === this.generation) return build;
			if (this.outlastsSettleBound()) throw new VendorGraphUnsettledError();
			return this.waitForBuildContaining(graph, entryPath);
		});
	}

	/**
	 * Records that a reset discarded a build, and says whether resets have kept discarding builds, with no commit in
	 * between, for longer than the bound.
	 *
	 * @remarks
	 * A discarded build always schedules its replacement, so the graph keeps building until a build commits, and the
	 * commit ends the run; see {@link commitBuild}.
	 */
	private outlastsSettleBound(): boolean {
		this.unsettledSince ??= this.now();
		return this.now() - this.unsettledSince >= VENDOR_GRAPH_SETTLE_BOUND_MS;
	}

	/**
	 * Schedules a build of every known entry of `graph` after a quiet period, restarting the period on each call, up to
	 * a maximum wait from the first call.
	 *
	 * @remarks
	 * Builds of one graph run one at a time through its queue, and the entry list is read when a build starts, so
	 * an entry added while a build runs lands in the next one.
	 */
	private scheduleBuild(graph: VendorGraph): Promise<VendorGraphBuild> {
		if (graph.scheduled) {
			clearTimeout(graph.scheduled.timer);
			const remaining = Math.max(0, graph.scheduled.scheduledAt + VENDOR_GRAPH_MAX_BATCH_WAIT_MS - this.now());
			graph.scheduled.timer = setTimeout(
				() => this.startBuild(graph),
				Math.min(VENDOR_GRAPH_QUIET_PERIOD_MS, remaining),
			);
			return graph.scheduled.promise;
		}

		let resolve: (build: VendorGraphBuild | PromiseLike<VendorGraphBuild>) => void = () => {};
		const promise = new Promise<VendorGraphBuild>((resolvePromise) => {
			resolve = resolvePromise;
		});
		graph.scheduled = {
			promise,
			resolve,
			timer: setTimeout(() => this.startBuild(graph), VENDOR_GRAPH_QUIET_PERIOD_MS),
			scheduledAt: this.now(),
		};
		return promise;
	}

	private startBuild(graph: VendorGraph): void {
		const scheduled = graph.scheduled;
		if (!scheduled) {
			return;
		}
		graph.scheduled = undefined;
		graph.queue = graph.queue.then(() => this.runBuild(graph, scheduled));
	}

	/**
	 * @remarks
	 * A build of an older generation, one an invalidation or install change made obsolete while it ran, is never
	 * committed. Its waiters get the build of the current generation scheduled in its place, so a render never sends
	 * HTML on the strength of a discarded build, until the resets outlast the bound: they then get the discarded build,
	 * which {@link waitForBuildContaining} refuses, while the replacement still builds.
	 */
	private async runBuild(graph: VendorGraph, scheduled: ScheduledVendorGraphBuild): Promise<void> {
		const generation = this.generation;
		const entries = [...graph.entries.values()];
		const promise = this.buildGraph(graph, entries, new Map(graph.failed), generation);
		const running: RunningVendorGraphBuild = {
			generation,
			entryPaths: new Set(entries.map((entry) => entry.entryPath)),
			promise,
		};
		graph.running = running;

		const build = await promise;
		if (graph.running === running) {
			graph.running = undefined;
		}
		if (generation !== this.generation) {
			const replacement = this.scheduleBuild(graph);
			scheduled.resolve(this.outlastsSettleBound() ? build : replacement);
			return;
		}
		try {
			this.commitBuild(graph, build);
			this.revalidateToolbar(graph);
		} catch (error) {
			appLogger.error(`[dev-transform] Vendor graph update failed: ${String(error)}`);
		} finally {
			scheduled.resolve(build);
		}
	}

	/**
	 * @remarks
	 * A build that changes or drops a file of the previous build moves the graph to a new version and reports the
	 * change, so connected pages reload; one that only adds files keeps the version.
	 */
	private commitBuild(graph: VendorGraph, build: VendorGraphBuild): void {
		const previous = graph.current;
		graph.current = build;
		this.sourceFailures.clear();
		this.unsettledSince = undefined;
		for (const [entryPath, error] of build.failed) {
			if (!graph.failed.has(entryPath)) graph.failedAt.set(entryPath, this.now());
			graph.failed.set(entryPath, error);
		}
		const changed = [...(previous?.outputs ?? [])].some(([url, content]) => build.outputs.get(url) !== content);
		if (changed) this.graphChanges += 1;
		for (const each of this.graphs.values()) this.stampServed(each);
		if (changed) this.onVendorGraphChange?.();
		this.persistEntries();
	}

	/**
	 * Rebuilds the toolbar's graph when `committed` accepted a package root that the toolbar's own build conflicts
	 * with.
	 *
	 * @remarks
	 * The two graphs build in parallel, so the toolbar can pass before the other graph accepts core's copy of a
	 * package the toolbar holds its own copy of. The toolbar never establishes a root, so the rebuild checks it
	 * against every accepted root again and turns it off. Until that build commits the toolbar is unavailable
	 * at once, in HTML injection and in direct requests, so no page loads the copy that just lost.
	 */
	private revalidateToolbar(committed: VendorGraph): void {
		const toolbarGraph = this.toolbarGraph;
		if (!toolbarGraph) return;
		if (toolbarGraph === committed) {
			if (this.toolbarSuspension && !this.findToolbarConflict()) this.toolbarSuspension = undefined;
			return;
		}
		const conflict = this.findToolbarConflict();
		if (!conflict) return;
		this.toolbarSuspension = new Error(
			formatVendorPrebundleError(
				'the Dev Toolbar',
				`Two installed copies of "${conflict.name}" were found at "${conflict.accepted}" and "${conflict.root}". Align the installed versions so dev uses one package root.`,
			),
		);
		void this.scheduleBuild(toolbarGraph);
	}

	private findToolbarConflict(): { name: string; root: string; accepted: string } | undefined {
		for (const [name, root] of this.toolbarRoots) {
			const accepted = this.packageRoots.get(name);
			if (accepted !== undefined && accepted !== root) return { name, root, accepted };
		}
		return undefined;
	}

	/**
	 * Builds `entries` as one graph, isolating the entries that fail.
	 *
	 * @remarks
	 * When the graph fails, each entry builds alone to find the failing ones, and the graph builds again without
	 * them, so one broken package does not take every vendor down. Entries in `failed` are left out and keep
	 * their error. When no entry is isolated, because every entry builds alone or none does, or when anything
	 * throws, the graph failed as a whole: see {@link DevTransformVendorRegistry.keepLastGoodBuild}.
	 */
	private async buildGraph(
		graph: VendorGraph,
		entries: readonly VendorEntry[],
		knownFailed: ReadonlyMap<string, Error>,
		generation: number,
	): Promise<VendorGraphBuild> {
		const readSince = Date.now();
		const failed = new Map(knownFailed);
		const undeliverable: UndeliverableImport[] = [];
		const entryPaths = new Set(entries.map((entry) => entry.entryPath));
		const finish = (result?: Extract<BuildResult, { success: true }>): VendorGraphBuild => {
			return {
				generation,
				entryPaths,
				outputs: result ? this.collectOutputs(result) : new Map(),
				commonJsEntryPaths: new Set(
					(result?.dependencyGraph.commonJsEntrypoints ?? []).map((entryPath) => path.resolve(entryPath)),
				),
				errors: failed,
				failed,
				undeliverable: new Map(
					Object.entries(result?.dependencyGraph.entrypoints ?? {}).map(([entryPath, moduleIds]) => {
						const files = new Set(moduleIds.map(fileFromRolldownModuleId));
						return [entryPath, undeliverable.filter(({ importer }) => files.has(importer))];
					}),
				),
			};
		};
		const failGraph = (error: Error, entryErrors: ReadonlyMap<string, Error> = new Map()) =>
			this.keepLastGoodBuild(graph, { generation, entries, entryPaths, failed, error, entryErrors });

		try {
			let toBuild = entries.filter((entry) => !failed.has(entry.entryPath));
			if (toBuild.length === 0) {
				return finish();
			}

			let result = await this.bundleGraph(graph, toBuild, generation, undeliverable);
			if (!result.success) {
				const graphError = createPrebundleError(describeEntries(toBuild), result);
				if (toBuild.length === 1) return failGraph(graphError);

				const isolatedErrors = await this.findIsolatedBuildErrors(graph, toBuild, generation);
				if (isolatedErrors.size === 0 || isolatedErrors.size === toBuild.length) {
					return failGraph(graphError, isolatedErrors);
				}
				for (const [entryPath, error] of isolatedErrors) failed.set(entryPath, error);
				toBuild = toBuild.filter((entry) => !failed.has(entry.entryPath));
				result = await this.bundleGraph(graph, toBuild, generation, undeliverable);
			}

			while (result.success) {
				const { roots, duplicates } = this.checkPackageCopies(toBuild, result);
				if (duplicates.size === 0) {
					const build = finish(result);
					if (generation === this.generation) this.packageRoots = roots;
					this.recordBundledInputs(result, readSince);
					return build;
				}
				for (const [entryPath, error] of duplicates) failed.set(entryPath, error);
				toBuild = toBuild.filter((entry) => !failed.has(entry.entryPath));
				if (toBuild.length === 0) return finish();
				result = await this.bundleGraph(graph, toBuild, generation, undeliverable);
			}
			return failGraph(createPrebundleError(describeEntries(toBuild), result));
		} catch (error) {
			return failGraph(error instanceof Error ? error : new Error(String(error)));
		}
	}

	/**
	 * Records each source module of a successful build as a read of the app.
	 *
	 * @remarks
	 * An edit to a file of a linked workspace package restarts the dev server only when the app read that file, and a
	 * module that only the browser imports is read by no other build. Installed modules are skipped: they are not
	 * watched.
	 *
	 * @param readSince - When the build began, in milliseconds since the epoch, before it read anything.
	 */
	private recordBundledInputs({ dependencyGraph }: Extract<BuildResult, { success: true }>, readSince: number): void {
		const buildInputIndex = this.appConfig.appRuntime?.build?.buildInputIndex;
		if (!buildInputIndex) return;
		for (const moduleIds of Object.values(dependencyGraph.entrypoints)) {
			for (const moduleId of moduleIds) {
				const file = fileFromRolldownModuleId(moduleId);
				if (file && !file.split('/').includes('node_modules')) buildInputIndex.recordWatchPath(file, readSince);
			}
		}
	}

	private async findIsolatedBuildErrors(
		graph: VendorGraph,
		entries: readonly VendorEntry[],
		generation: number,
	): Promise<Map<string, Error>> {
		const failures = await Promise.all(
			entries.map(async (entry) => {
				const result = await this.bundleGraph(graph, [entry], generation);
				return result.success
					? []
					: [[entry.entryPath, createPrebundleError(entry.specifier, result)] as const];
			}),
		);
		return new Map(failures.flat());
	}

	/**
	 * @remarks
	 * Check each entry's resolved closure before serving it. This includes transitive imports and the core
	 * imports rewritten to URLs in the other graph. The registry's own core is already in use by the HMR
	 * client, so an import that resolves to another core root always fails. For other Ecopages packages,
	 * a successful entry establishes the root shared by subsequent entries in either graph.
	 *
	 * The Dev Toolbar entry is checked last and never establishes a root. A copy of a package the app or an
	 * Integration uses, whether it was built before or after the toolbar, wins over the toolbar's own copy: the
	 * toolbar fails and stays off, and the app's entries keep working (DEV-112).
	 */
	private checkPackageCopies(
		entries: readonly VendorEntry[],
		{ dependencyGraph }: Extract<BuildResult, { success: true }>,
	): { roots: Map<string, string>; duplicates: Map<string, Error> } {
		const roots = new Map(this.packageRoots);
		if (CORE_PACKAGE) roots.set(CORE_PACKAGE.name, CORE_PACKAGE.root);
		const duplicates = new Map<string, Error>();
		const owners = new Map<string, ReturnType<typeof publishedEcopagesPackageIdentityOf>>();
		const ordered = [...entries].sort(
			(a, b) => Number(a.entryPath === this.toolbarEntryPath) - Number(b.entryPath === this.toolbarEntryPath),
		);
		for (const { entryPath, specifier } of ordered) {
			const entryRoots = new Map<string, string>();
			for (const moduleId of dependencyGraph.entrypoints[entryPath] ?? [entryPath]) {
				if (!owners.has(moduleId)) owners.set(moduleId, this.findModulePackage(moduleId));
				const owner = owners.get(moduleId);
				if (!owner) continue;
				const first = roots.get(owner.name) ?? entryRoots.get(owner.name);
				if (first && first !== owner.root) {
					const detail = `Two installed copies of "${owner.name}" were found at "${first}" and "${owner.root}". Align the installed versions so dev uses one package root.`;
					duplicates.set(entryPath, new Error(formatVendorPrebundleError(specifier, detail)));
					if (entryPath === this.toolbarEntryPath) this.toolbarRoots = new Map();
					break;
				}
				entryRoots.set(owner.name, owner.root);
			}
			if (duplicates.has(entryPath)) continue;
			if (entryPath === this.toolbarEntryPath) {
				this.toolbarRoots = entryRoots;
				continue;
			}
			for (const [name, root] of entryRoots) roots.set(name, root);
		}
		return { roots, duplicates };
	}

	private findModulePackage(moduleId: string): ReturnType<typeof publishedEcopagesPackageIdentityOf> {
		const file =
			this.entriesByUrl.get(stripModuleUrlQuery(moduleId))?.entry.entryPath ?? fileFromRolldownModuleId(moduleId);
		if (!file) return undefined;
		return publishedEcopagesPackageIdentityOf(fileSystem.exists(file) ? fileSystem.realpath(file) : file);
	}

	/**
	 * The build of a graph that failed as a whole: the outputs of the last build, with an error for each entry
	 * that has none.
	 *
	 * @remarks
	 * A whole-graph failure can be transient, such as one during a package install, so no entry is marked
	 * failed and the next build tries every entry again. An entry without a previous output gets its own error
	 * when it failed alone, otherwise the graph error. A request for such an entry made after a backoff schedules
	 * that next build, so the error does not stick; the backoff keeps a lasting failure from rebuilding the graph,
	 * with its per-entry isolation builds, on every request.
	 */
	private keepLastGoodBuild(
		graph: VendorGraph,
		failure: {
			generation: number;
			entries: readonly VendorEntry[];
			entryPaths: ReadonlySet<string>;
			failed: ReadonlyMap<string, Error>;
			error: Error;
			entryErrors: ReadonlyMap<string, Error>;
		},
	): VendorGraphBuild {
		const lastGood = graph.current;
		const outputs = new Map(lastGood?.outputs);
		const errors = new Map<string, Error>();
		for (const entry of failure.entries) {
			if (failure.failed.has(entry.entryPath)) outputs.delete(entry.url);
			if (outputs.has(entry.url)) continue;
			errors.set(
				entry.entryPath,
				failure.failed.get(entry.entryPath) ?? failure.entryErrors.get(entry.entryPath) ?? failure.error,
			);
		}
		appLogger.error(
			`[dev-transform] Vendor graph build failed; built vendors keep their last good output.\n${failure.error.message}`,
		);
		return {
			generation: failure.generation,
			entryPaths: failure.entryPaths,
			outputs,
			commonJsEntryPaths: lastGood?.commonJsEntryPaths ?? new Set(),
			errors,
			failed: failure.failed,
			undeliverable: lastGood?.undeliverable ?? new Map(),
			failedAt: this.now(),
		};
	}

	/**
	 * Keeps the `@ecopages/core` imports of module-first packages out of their graph, pointing each at its
	 * browser-first entry URL.
	 *
	 * @remarks
	 * A package such as a router imports core's browser modules. Bundled into the module-first graph, they would
	 * be a second copy next to the browser-first one that Pages import, and would move between that graph's chunks
	 * as other packages that import them arrive. The import becomes the entry's stable URL instead, which a browser
	 * request then builds like any other entry. The URL carries the graph version token, which
	 * {@link DevTransformVendorRegistry.tryHandleVendorRequest} fills in when the file is served: the build output stays
	 * the same from one graph version to the next, and the file's imports still name the version of the document.
	 */
	private createBrowserFirstImportsPlugin(): EcoBuildPlugin {
		return {
			name: 'ecopages-dev-vendor-browser-first-imports',
			setup: (build) => {
				build.onResolve({ filter: BROWSER_FIRST_SPECIFIER }, (args) => {
					const resolveDir =
						args.importer && path.isAbsolute(args.importer)
							? resolveImporterDir(args.importer)
							: this.rootResolveDir;
					const resolved = resolveBarePackageBrowserEntry(this.appConfig.rootDir, args.path, resolveDir);
					if (!resolved) return undefined;
					const { url } = this.addEntry(args.path, resolveDir, resolved.path).entry;
					return { path: `${url}?${GRAPH_VERSION_PARAM}=${GRAPH_VERSION_TOKEN}`, external: true };
				});
			},
		};
	}

	/**
	 * @remarks
	 * The registry generation enters the build request identity through a plugin that does nothing else, so a build
	 * of a new generation never shares the in-flight or request-scoped result of one that read the packages before an
	 * install or invalidation.
	 *
	 * @param undeliverable - Receives the stylesheet imports no Page is known to deliver yet, which
	 * {@link warnUndeliverable} checks once a browser asks for the entry.
	 */
	private async bundleGraph(
		graph: VendorGraph,
		entries: readonly VendorEntry[],
		generation: number,
		undeliverable: UndeliverableImport[] = [],
	): Promise<BuildResult> {
		const vendorPlugins = this.resolveVendorBundlePlugins ? await this.resolveVendorBundlePlugins() : [];
		const graphPlugins = graph.key === 'module-first' ? [this.createBrowserFirstImportsPlugin()] : [];
		return this.browserBundleService.bundle({
			lane: 'build',
			entrypoints: {
				...Object.fromEntries(entries.map((entry) => [path.basename(entry.url, '.js'), entry.entryPath])),
				[PIN_ENTRY_NAME]: PIN_SPECIFIER,
				[RUNTIME_PIN_ENTRY_NAME]: RUNTIME_PIN_SPECIFIER,
			},
			outdir: this.resolveOutdir(),
			naming: '[name]',
			writeToDisk: false,
			minify: false,
			externalPackages: false,
			treeshaking: true,
			splitting: true,
			conditions: [...graph.conditions],
			reportUndeliverableStylesheet: (error, { importer, reachesPage }) =>
				undeliverable.push({ error, importer, reachesPage }),
			excludeAppBuildPlugins: resolveAppBuildPlugins(this.appConfig, 'browser').map((plugin) => plugin.name),
			plugins: [
				createVendorPinPlugin(entries),
				...graphPlugins,
				...vendorPlugins,
				{ name: 'ecopages-dev-vendor-generation', cacheKey: String(generation), setup: () => {} },
			],
		});
	}

	/**
	 * @remarks
	 * Every output lands in one directory, so the relative imports between entries and chunks resolve under
	 * `/assets/vendors/` in the browser as they are.
	 */
	private collectOutputs(result: Extract<BuildResult, { success: true }>): Map<string, string> {
		const outdir = this.resolveOutdir();
		const outputs = new Map<string, string>();
		for (const output of result.outputs) {
			if (typeof output.content !== 'string') continue;
			const relative = path.relative(outdir, output.path);
			outputs.set(`/${RESOLVED_ASSETS_VENDORS_DIR}/${relative}`, output.content);
		}
		return outputs;
	}

	/**
	 * Stamps the files of `graph`'s build with the current graph version, so each is made once per version and per
	 * content.
	 *
	 * @remarks
	 * The build output holds the graph version token of a browser-first import and relative imports of its own chunks;
	 * see {@link stampVendorOutput}. The version is shared by every graph, so a commit that moves it stamps them all.
	 * A file whose content and version did not change keeps its stamped bytes and `ETag`.
	 */
	private stampServed(graph: VendorGraph): void {
		const version = this.graphVersion;
		const outputs = graph.current?.outputs ?? new Map<string, string>();
		const prefix = `/${RESOLVED_ASSETS_VENDORS_DIR}/`;
		const files = new Set([...outputs.keys()].map((url) => url.slice(prefix.length)));
		const served = new Map<string, ServedOutput>();
		for (const [url, source] of outputs) {
			const previous = graph.served.get(url);
			if (previous && previous.version === version && previous.source === source) {
				served.set(url, previous);
				continue;
			}
			const content = stampVendorOutput(source, version, files);
			served.set(url, { source, version, content, etag: `"${contentHash(content, 16)}"` });
		}
		graph.served = served;
	}

	private async findOutput(url: string): Promise<VendorOutputLookup> {
		const built = this.findBuiltOutput(url);
		if (built) {
			return built;
		}

		const known = this.entriesByUrl.get(url);
		if (known) {
			const build = await this.waitForBuildContaining(known.graph, known.entry.entryPath);
			const error = build.errors.get(known.entry.entryPath);
			if (error) {
				return { error };
			}
			return build.outputs.has(url) ? { graph: known.graph, url } : null;
		}

		return null;
	}

	/**
	 * @remarks
	 * After {@link DevTransformVendorRegistry.invalidateAll} an entry URL waits for the rebuild, but a chunk or an
	 * entry URL that is no longer known is still served from the previous build until the rebuild commits, so an
	 * open page can load its lazy chunks; a rebuild that changes a file of the previous build then reloads the page.
	 */
	private findBuiltOutput(url: string): VendorOutputLookup {
		const known = this.entriesByUrl.get(url);
		for (const graph of this.graphs.values()) {
			const build = graph.current;
			if (!build || (known && build.generation !== this.generation)) continue;
			if (build.outputs.has(url)) {
				return { graph, url };
			}
			const entryPath = known?.graph === graph ? known.entry.entryPath : undefined;
			const error =
				entryPath && !this.isRetryDue(graph, build, entryPath) ? build.errors.get(entryPath) : undefined;
			if (error) {
				return { error };
			}
		}
		return null;
	}

	/**
	 * Whether a request for an entry with no output in `build` should build the graph again.
	 *
	 * @remarks
	 * An entry that failed with the whole graph is retried once the cooldown has passed. An entry that failed alone
	 * stays out of the builds of the generation, so that one broken package does not cost every build its isolation,
	 * until {@link releaseDueFailure} lets it back in: the retry is then due, and the next build holds the entry again.
	 */
	private isRetryDue(graph: VendorGraph, build: VendorGraphBuild, entryPath: string): boolean {
		if (!build.errors.has(entryPath)) return false;
		if (build.failed.has(entryPath)) return !graph.failed.has(entryPath);
		return build.failedAt !== undefined && this.now() - build.failedAt >= VENDOR_GRAPH_RETRY_BACKOFF_MS;
	}

	/**
	 * Lets an entry that failed alone into the next build of its graph once the cooldown has passed.
	 *
	 * @remarks
	 * A resolution of the entry calls it, and {@link releaseDueFailures} for a module that serves its last good code, so
	 * the retry follows a request for the entry, as that of a graph that failed as a whole does, and never runs on its
	 * own.
	 */
	private releaseDueFailure(graph: VendorGraph, entryPath: string): void {
		const failedAt = graph.failedAt.get(entryPath);
		if (failedAt === undefined || this.now() - failedAt < VENDOR_GRAPH_RETRY_BACKOFF_MS) return;
		graph.failed.delete(entryPath);
		graph.failedAt.delete(entryPath);
	}

	/** The generation builds of the current state belong to: that of the dev state's last reset. */
	private get generation(): number {
		return this.state.resetGeneration;
	}

	/** The graph's last build when it belongs to the current generation. */
	private currentBuild(graph: VendorGraph): VendorGraphBuild | undefined {
		return graph.current?.generation === this.generation ? graph.current : undefined;
	}

	private resolveOutdir(): string {
		return path.join(this.appConfig.absolutePaths.workDir, 'vendor-memory');
	}

	private resolveEntriesFile(): string {
		return path.join(this.appConfig.absolutePaths.workDir, VENDOR_ENTRIES_FILE);
	}

	/**
	 * Seeds the known entries from the previous dev process.
	 *
	 * @remarks
	 * A file of another format version is ignored. A source whose directory no longer exists is skipped, since
	 * resolving from a missing directory walks up to an ancestor's install and could seed a copy no importer uses.
	 * A specifier that no longer resolves from its directory, or now belongs to another graph, is skipped too.
	 */
	private seedPersistedEntries(): void {
		const file = this.resolveEntriesFile();
		if (!fileSystem.exists(file)) {
			return;
		}

		let persisted: unknown;
		try {
			persisted = JSON.parse(fileSystem.readFileSync(file));
		} catch {
			return;
		}
		if (!isPersistedVendorEntries(persisted)) {
			return;
		}

		for (const { specifier, resolveDir, conditions } of persisted.entries) {
			if (getVendorGraphKey(specifier) !== conditions || !fileSystem.exists(resolveDir)) continue;
			const resolved = resolveBarePackageBrowserEntry(this.appConfig.rootDir, specifier, resolveDir);
			if (resolved) this.addEntry(specifier, resolveDir, resolved.path);
		}
	}

	/**
	 * Writes every known specifier and directory pair, except those of entries that failed alone while others built.
	 *
	 * @remarks
	 * Such an entry would make the next start's first build fail and isolate every entry again before it answers; an
	 * import of it still reaches the graph when a module that imports it is crawled or served. A graph that failed as
	 * a whole keeps every entry, its first build included: the failure can be transient, such as one during an
	 * install, and dropping the entries would cost the next start its seed. The write is synchronous so it finishes
	 * before the build's waiters resume; a failed write only costs the next process its seed, so it is logged at debug
	 * level.
	 */
	private persistEntries(): void {
		const persisted: PersistedVendorEntries = {
			version: VENDOR_ENTRIES_VERSION,
			entries: [...this.graphs.values()].flatMap((graph) =>
				[...graph.entries.values()]
					.filter((entry) => !graph.failed.has(entry.entryPath) && entry.entryPath !== this.toolbarEntryPath)
					.flatMap((entry) => entry.sources.map((source) => ({ ...source, conditions: graph.key }))),
			),
		};
		const contents = `${JSON.stringify(persisted, null, '\t')}\n`;
		if (contents === this.persistedContents) {
			return;
		}

		const file = this.resolveEntriesFile();
		try {
			fileSystem.write(file, contents);
			this.persistedContents = contents;
		} catch (error) {
			appLogger.debug(`[dev-transform] Could not write ${file}: ${String(error)}`);
		}
	}

	private resolvePackageEntry(specifier: string, resolveDir: string): string {
		const resolved = resolveBarePackageBrowserEntry(this.appConfig.rootDir, specifier, resolveDir);
		if (!resolved) {
			throw new Error(unresolvedEntryMessage(this.appConfig.rootDir, specifier, resolveDir));
		}

		return resolved.path;
	}

	/** Where a bare import that no module imports resolves from. */
	private get rootResolveDir(): string {
		return resolveDirectory(this.appConfig.rootDir);
	}
}

function unresolvedEntryMessage(rootDir: string, specifier: string, resolveDir: string): string {
	const directory = displayAppFile(rootDir, resolveDir) || '.';
	return `[dev-transform] Unable to resolve bare import "${specifier}" from ${directory} for vendor prebundle`;
}

/** The `name` of a `package.json`, or `undefined` when the file is missing or unreadable. */
function readPackageName(manifest: string): string | undefined {
	if (!fileSystem.exists(manifest)) return undefined;
	try {
		const parsed: unknown = JSON.parse(fileSystem.readFileSync(manifest));
		return typeof parsed === 'object' && parsed !== null && 'name' in parsed && typeof parsed.name === 'string'
			? parsed.name
			: undefined;
	} catch {
		return undefined;
	}
}

/** The installed directory of `packageName` that holds `entryPath`, or the entry's directory when none is found. */
function findPackageDir(entryPath: string, packageName: string): string {
	let directory = path.dirname(entryPath);
	while (true) {
		if (readPackageName(path.join(directory, 'package.json')) === packageName) return directory;
		const parent = path.dirname(directory);
		if (parent === directory) return path.dirname(entryPath);
		directory = parent;
	}
}

/** A directory with its symlinks resolved, or as given when it does not exist. */
function resolveDirectory(directory: string): string {
	try {
		return fileSystem.realpath(path.resolve(directory));
	} catch {
		return path.resolve(directory);
	}
}

/**
 * The directory a module's bare imports resolve from.
 *
 * @remarks
 * Symlinks are resolved first, as Node and Rolldown do, so a package linked into the pnpm store finds its own
 * dependencies beside it in the store rather than in the linking `node_modules`.
 */
export function resolveImporterDir(importer: string): string {
	return resolveDirectory(path.dirname(path.resolve(importer)));
}

function createVendorGraph(key: VendorGraphKey, conditions: readonly string[]): VendorGraph {
	return {
		key,
		conditions,
		entries: new Map(),
		failed: new Map(),
		failedAt: new Map(),
		queue: Promise.resolve(),
		served: new Map(),
	};
}

function isPersistedVendorEntries(value: unknown): value is PersistedVendorEntries {
	if (
		typeof value !== 'object' ||
		value === null ||
		!('version' in value) ||
		value.version !== VENDOR_ENTRIES_VERSION ||
		!('entries' in value) ||
		!Array.isArray(value.entries)
	) {
		return false;
	}
	return value.entries.every(
		(entry: unknown) =>
			typeof entry === 'object' &&
			entry !== null &&
			'specifier' in entry &&
			typeof entry.specifier === 'string' &&
			'resolveDir' in entry &&
			typeof entry.resolveDir === 'string' &&
			'conditions' in entry &&
			(entry.conditions === 'browser-first' || entry.conditions === 'module-first'),
	);
}

function describeEntries(entries: readonly VendorEntry[]): string {
	return entries.map((entry) => entry.specifier).join(', ');
}

function createPrebundleError(specifier: string, result: BuildFailure): Error {
	return new Error(formatVendorPrebundleError(specifier, result.logs.map(formatBuildLog).join('\n')));
}

function formatVendorPrebundleError(specifier: string, details: string): string {
	if (details.includes(BROWSER_NODE_BUILTIN_GUARD_MARKER)) {
		return (
			`[dev-transform] Bare import "${specifier}" resolved to a server-only entry. ` +
			`Import a browser subpath of the package.` +
			(details ? `\n${details}` : '')
		);
	}

	return details
		? `[dev-transform] Vendor prebundle failed for ${specifier}:\n${details}`
		: `[dev-transform] Vendor prebundle failed for ${specifier}`;
}

function sanitizeSpecifierForFileName(specifier: string): string {
	return nameEntry(specifier).replaceAll(/^@/gu, '').replaceAll(/[/:@]/gu, '-');
}
