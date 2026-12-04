/**
 * ContentProcessorPlugin
 * @module @ecopages/content-processor
 */

import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { isEcopagesEnvEnabled } from '@ecopages/core/processor';
import {
	loadProductionServerModules,
	missingProductionServerModuleError,
	shouldBuildPagesUnifiedGraph,
} from '@ecopages/core/build';
import { requireAppRuntime } from '@ecopages/core/integration';
import {
	mergeProcessorOptions,
	Processor,
	resolveGeneratedPath,
	writeGeneratedTypesPackage,
	type EcoBuildPlugin,
	type ProcessorConfig,
	type ProcessorWatchChanges,
	type ProcessorWatchConfig,
} from '@ecopages/core/processor';
import { Logger } from '@ecopages/logger';
import {
	renderCollectionComponentsModule,
	renderCollectionBrowserModule,
	renderCollectionEntriesModule,
	renderVirtualModuleTypes,
} from './codegen.ts';
import { compareEntriesBySlug } from './sort.ts';
import { ContentScanner } from './content-scanner.ts';
import {
	createContentPlugin,
	createContentPluginBundler,
	getCollectionCachePath,
	getCollectionBrowserCachePath,
	getCollectionServerCachePath,
} from './content-plugins.ts';
import { createContentServerBoundaryPlugin } from './content-server-boundary-plugin.ts';
import { COLLECTION_NAME_PATTERN, CONTENT_PROCESSOR_NAME } from './constants.ts';
import type { ContentProcessorConfig } from './collection-types.ts';
import { buildContentDevPrewarmPathnames } from './dev-prewarm-paths.ts';
import {
	buildCollectionServerModule,
	type CollectionServerBuildArtifact,
} from './collection-server-module-build.service.ts';

type ContentCollectionWatchChanges = {
	regenerate: boolean;
	changedEntries: string[];
	invalidateServerArtifact: boolean;
};

const logger = new Logger('[@ecopages/content-processor]', {
	debug: isEcopagesEnvEnabled('ECOPAGES_LOGGER_DEBUG'),
});

function assertValidCollectionName(collectionName: string): void {
	if (!COLLECTION_NAME_PATTERN.test(collectionName)) {
		throw new Error(
			`Invalid content collection name "${collectionName}". Use kebab-case identifiers matching ${COLLECTION_NAME_PATTERN}.`,
		);
	}
}

/**
 * Build-time processor that scans configured content collections and exposes
 * each one as `ecopages:content/<collection>` virtual modules.
 */
export class ContentProcessorPlugin extends Processor<ContentProcessorConfig> {
	private collectionsGeneration?: Promise<void>;
	private readonly scanners = new Map<string, ContentScanner>();
	private readonly collectionBuildPromises = new Map<string, Promise<void>>();
	private readonly collectionGenerations = new Map<string, number>();
	private readonly collectionServerArtifacts = new Map<string, CollectionServerBuildArtifact>();

	/**
	 * Collections whose generated modules may not match the files on disk.
	 *
	 * @remarks
	 * A collection joins this set when a regeneration starts and leaves it when that
	 * regeneration completes. One that failed, for example on invalid frontmatter,
	 * stays in it so the next file change regenerates instead of diffing against a
	 * manifest that never reached the generated modules.
	 */
	private readonly staleCollections = new Set<string>();

	/**
	 * Absolute paths to generated collection entry modules, keyed by collection name.
	 * Virtual-module plugins close over this object so mutations stay live.
	 */
	public readonly collectionModules: Record<string, string> = {};

	/**
	 * Absolute paths to generated server-only component resolver modules.
	 */
	public readonly collectionServerModules: Record<string, string> = {};

	/** Absolute paths to generated browser-safe component loader modules. */
	public readonly collectionBrowserModules: Record<string, string> = {};

	/**
	 * Absolute paths to pre-built collection server artifacts for route-module externalization.
	 */
	public readonly collectionServerCompiledModules: Record<string, string> = {};

	constructor(config: Omit<ProcessorConfig<ContentProcessorConfig>, 'name'>) {
		const defaultWatchConfig: ProcessorWatchConfig = {
			paths: [],
			extensions: ['.mdx', '.md', '.ts', '.tsx', '.js', '.jsx', '.json'],
			onChanges: async (changes) => this.handleContentFileChanges(changes),
		};

		super({
			...config,
			name: CONTENT_PROCESSOR_NAME,
			watch: config.watch ? mergeProcessorOptions(defaultWatchConfig, config.watch) : defaultWatchConfig,
		});
	}

	private get browserPlugins(): EcoBuildPlugin[] {
		return [
			createContentServerBoundaryPlugin(),
			createContentPluginBundler(
				this.collectionModules,
				this.collectionServerModules,
				this.collectionServerCompiledModules,
				this.collectionBrowserModules,
				() => this.ensureCollectionsGenerated(),
			),
		].map((plugin) => ({ ...plugin, environments: ['browser'] as Array<'browser'> }));
	}

	override plugins(): EcoBuildPlugin[] {
		return [
			{
				...createContentPlugin(
					this.collectionModules,
					this.collectionServerModules,
					this.collectionServerCompiledModules,
					(collectionName) => this.ensureCollectionServerArtifact(collectionName),
					() => this.ensureCollectionsGenerated(),
					() => this.inlinesServerModules(),
				),
				environments: ['server'],
			},
			...this.browserPlugins,
		];
	}

	override listProductionServerModuleEntries(): string[] {
		return [...Object.values(this.collectionModules), ...Object.values(this.collectionServerModules)];
	}

	/**
	 * Points collection virtual modules at the files `ecopages build` emitted.
	 *
	 * @remarks
	 * Production `ecopages start` skips `setup()`, so this must not scan sources or write under `.eco/`.
	 */
	override async restoreProductionRuntime(): Promise<void> {
		if (!this.context?.cache) {
			return;
		}

		const manifest = loadProductionServerModules(this.context.config);
		if (!manifest) {
			return;
		}

		this.initializeWatchPaths();

		for (const collectionName of Object.keys(this.getCollectionsConfig())) {
			const entriesSource = getCollectionCachePath(this.context.cache, collectionName);
			const serverSource = getCollectionServerCachePath(this.context.cache, collectionName);
			const entriesKey = this.toSourceKey(entriesSource);
			const serverKey = this.toSourceKey(serverSource);
			const entriesOutput = this.resolveEmittedModule(manifest, entriesKey);
			const serverOutput = this.resolveEmittedModule(manifest, serverKey);
			if (!entriesOutput || !serverOutput) {
				throw missingProductionServerModuleError(entriesOutput ? serverKey : entriesKey);
			}

			this.collectionModules[collectionName] = entriesOutput;
			this.collectionServerModules[collectionName] = serverOutput;
			this.collectionServerCompiledModules[collectionName] = serverOutput;
		}

		this.collectionsGeneration = Promise.resolve();
	}

	private toSourceKey(filePath: string): string {
		if (!this.context) {
			throw new Error('Content processor requires context to be set');
		}

		return path.relative(this.context.rootDir, filePath);
	}

	private resolveEmittedModule(
		manifest: { outdir: string; modules: Record<string, string> },
		sourceKey: string,
	): string | undefined {
		const relativePath = manifest.modules[sourceKey];
		return relativePath ? path.join(manifest.outdir, relativePath) : undefined;
	}

	private getCollectionsConfig(): ContentProcessorConfig['collections'] {
		if (!this.options?.collections) {
			throw new Error('Content processor requires `options.collections`');
		}
		return this.options.collections;
	}

	private getCollectionContentRoot(contentDir: string): string {
		if (!this.context) {
			throw new Error('Content processor requires context to be set');
		}
		return path.join(this.context.srcDir, contentDir);
	}

	private writeGeneratedFile(filePath: string, content: string): void {
		fileSystem.ensureDir(path.dirname(filePath));
		if (fileSystem.exists(filePath) && fileSystem.readFileSync(filePath) === content) {
			return;
		}
		fileSystem.write(filePath, content);
	}

	private getOrCreateScanner(collectionName: string): ContentScanner {
		const existing = this.scanners.get(collectionName);
		if (existing) {
			return existing;
		}

		const definition = this.getCollectionsConfig()[collectionName];
		if (!definition) {
			throw new Error(`Unknown content collection: ${collectionName}`);
		}

		const scanner = new ContentScanner({
			contentRoot: this.getCollectionContentRoot(definition.contentDir),
			orderBy: definition.orderBy ?? compareEntriesBySlug,
			extensions: definition.extensions,
			schema: definition.schema,
		});
		this.scanners.set(collectionName, scanner);
		return scanner;
	}

	private async regenerateCollectionModule(collectionName: string): Promise<void> {
		if (!this.context?.cache) {
			throw new Error('Content processor requires context to be set');
		}

		assertValidCollectionName(collectionName);

		const definition = this.getCollectionsConfig()[collectionName];
		if (!definition) {
			return;
		}

		this.staleCollections.add(collectionName);
		const scanner = this.getOrCreateScanner(collectionName);
		scanner.clearCache();

		const entrySources = await scanner.getEntrySources();
		const manifest = entrySources.map(({ entry }) => entry);
		const outputFile = getCollectionCachePath(this.context.cache, collectionName);
		const serverOutputFile = getCollectionServerCachePath(this.context.cache, collectionName);
		const browserOutputFile = getCollectionBrowserCachePath(this.context.cache, collectionName);
		const outputDir = path.dirname(outputFile);
		const entriesOutput = renderCollectionEntriesModule(collectionName, manifest);
		const componentsOutput = renderCollectionComponentsModule(
			collectionName,
			outputDir,
			this.context.rootDir,
			entrySources,
		);
		const browserOutput = renderCollectionBrowserModule(
			collectionName,
			outputDir,
			this.context.rootDir,
			entrySources,
		);

		this.writeGeneratedFile(outputFile, entriesOutput);
		this.writeGeneratedFile(serverOutputFile, componentsOutput);
		this.writeGeneratedFile(browserOutputFile, browserOutput);
		this.collectionModules[collectionName] = outputFile;
		this.collectionServerModules[collectionName] = serverOutputFile;
		this.collectionBrowserModules[collectionName] = browserOutputFile;
		this.invalidateCollectionServerArtifact(collectionName);
		this.staleCollections.delete(collectionName);

		logger.debug('Generated content collection module', {
			collectionName,
			outputFile,
			serverOutputFile,
			browserOutputFile,
			entryCount: manifest.length,
		});
	}

	/**
	 * Discards the compiled collection bundle after one of its MDX sources changes.
	 *
	 * @remarks
	 * A body-only edit leaves the generated manifest unchanged, but the compiled
	 * server collection embeds every entry's MDX module. Bumping the generation
	 * also prevents an already-running compilation from publishing stale output.
	 */
	private invalidateCollectionServerArtifact(collectionName: string): void {
		delete this.collectionServerCompiledModules[collectionName];
		this.collectionGenerations.set(collectionName, (this.collectionGenerations.get(collectionName) ?? 0) + 1);
	}

	private async regenerateCollectionEntriesModule(collectionName: string): Promise<void> {
		if (!this.context?.cache) {
			throw new Error('Content processor requires context to be set');
		}

		assertValidCollectionName(collectionName);

		const scanner = this.getOrCreateScanner(collectionName);
		const manifest = (await scanner.getManifest()).map((entry) => entry);
		const outputFile = getCollectionCachePath(this.context.cache, collectionName);
		const entriesOutput = renderCollectionEntriesModule(collectionName, manifest);

		this.writeGeneratedFile(outputFile, entriesOutput);
		this.collectionModules[collectionName] = outputFile;
	}

	private async regenerateCollections(collectionNames: Iterable<string>): Promise<void> {
		for (const collectionName of collectionNames) {
			await this.regenerateCollectionModule(collectionName);
		}
		this.generateTypes();
	}

	private async regenerateAllCollections(): Promise<void> {
		await this.regenerateCollections(Object.keys(this.getCollectionsConfig()));
	}

	private isCollectionEntryPath(
		normalizedPath: string,
		configuredExtensions: readonly string[] | undefined,
	): boolean {
		const extensions = configuredExtensions ?? ['.mdx'];
		return extensions.some((ext) => {
			const dotted = ext.startsWith('.') ? ext : `.${ext}`;
			return normalizedPath.endsWith(dotted);
		});
	}

	private async handleContentFileChanges({ created, changed, deleted }: ProcessorWatchChanges): Promise<void> {
		if (!this.context) {
			return;
		}

		const collectionChanges = this.collectCollectionWatchChanges({ created, changed, deleted });

		let shouldRegenerateTypes = false;

		for (const [collectionName, changes] of collectionChanges) {
			const regeneratedTypes = await this.applyCollectionWatchChanges(collectionName, changes);
			shouldRegenerateTypes ||= regeneratedTypes;
		}

		if (shouldRegenerateTypes) {
			this.generateTypes();
		}
	}

	private collectCollectionWatchChanges({
		created,
		changed,
		deleted,
	}: Pick<ProcessorWatchChanges, 'created' | 'changed' | 'deleted'>): Map<string, ContentCollectionWatchChanges> {
		const collectionChanges = new Map<string, ContentCollectionWatchChanges>();
		const events = [
			{ paths: created, event: 'create' as const },
			{ paths: changed, event: 'change' as const },
			{ paths: deleted, event: 'delete' as const },
		];

		for (const { paths, event } of events) {
			for (const filePath of paths) {
				const normalizedPath = path.normalize(filePath);
				for (const [collectionName, definition] of Object.entries(this.getCollectionsConfig())) {
					const contentRoot = this.getCollectionContentRoot(definition.contentDir);
					if (normalizedPath.startsWith(contentRoot + '/') || normalizedPath === contentRoot) {
						const changes = collectionChanges.get(collectionName) ?? {
							regenerate: false,
							changedEntries: [],
							invalidateServerArtifact: false,
						};
						collectionChanges.set(collectionName, changes);
						this.recordCollectionWatchChange(changes, normalizedPath, event, definition.extensions);
					}
				}
			}
		}

		return collectionChanges;
	}

	private recordCollectionWatchChange(
		changes: ContentCollectionWatchChanges,
		filePath: string,
		event: 'change' | 'create' | 'delete',
		configuredExtensions: readonly string[] | undefined,
	): void {
		if (!this.isCollectionEntryPath(filePath, configuredExtensions)) {
			changes.invalidateServerArtifact = true;
		} else if (event === 'change') {
			changes.changedEntries.push(filePath);
		} else {
			changes.regenerate = true;
		}
	}

	private async applyCollectionWatchChanges(
		collectionName: string,
		changes: ContentCollectionWatchChanges,
	): Promise<boolean> {
		if (changes.regenerate || this.staleCollections.has(collectionName)) {
			await this.regenerateCollectionModule(collectionName);
			return true;
		}

		const updateResult = await this.updateChangedCollectionEntries(collectionName, changes);
		if (updateResult === 'collection') {
			await this.regenerateCollectionModule(collectionName);
		} else if (updateResult === 'entries') {
			await this.regenerateCollectionEntriesModule(collectionName);
		}

		if (changes.invalidateServerArtifact && updateResult !== 'collection') {
			this.invalidateCollectionServerArtifact(collectionName);
		}

		return updateResult !== 'none';
	}

	private async updateChangedCollectionEntries(
		collectionName: string,
		changes: ContentCollectionWatchChanges,
	): Promise<'none' | 'entries' | 'collection'> {
		let result: 'none' | 'entries' | 'collection' = 'none';
		for (const filePath of changes.changedEntries) {
			changes.invalidateServerArtifact = true;
			const updateResult = await this.getOrCreateScanner(collectionName).updateEntryForPath(filePath, 'change');
			if (updateResult === 'structure') {
				result = 'collection';
			} else if (updateResult === 'manifest' && result === 'none') {
				result = 'entries';
			}
		}

		return result;
	}

	private initializeWatchPaths(): void {
		if (!this.watchConfig || !this.context) {
			return;
		}

		this.watchConfig.paths = Object.values(this.getCollectionsConfig()).map((definition) =>
			this.getCollectionContentRoot(definition.contentDir),
		);
	}

	private generateTypes(): void {
		if (!this.context) {
			throw new Error('Content processor requires context to be set');
		}

		const collectionNames = Object.keys(this.getCollectionsConfig());
		for (const collectionName of collectionNames) {
			assertValidCollectionName(collectionName);
		}

		const typesDir = resolveGeneratedPath('types', {
			root: this.context.rootDir,
			module: this.name,
			subPath: 'virtual-module.d.ts',
		});

		const content = renderVirtualModuleTypes(this.getCollectionsConfig(), {
			rootDir: this.context.rootDir,
			typesOutputFile: typesDir,
		});

		this.writeGeneratedFile(typesDir, content);

		const indexTypesDir = resolveGeneratedPath('types', {
			root: this.context.rootDir,
			module: this.name,
			subPath: 'index.d.ts',
		});

		this.writeGeneratedFile(indexTypesDir, 'import "./virtual-module.d.ts";\n');

		writeGeneratedTypesPackage({
			root: this.context.rootDir,
			module: this.name,
			packageName: '@types/ecopages-content-processor',
			writeFile: (filePath, content) => this.writeGeneratedFile(filePath, content),
		});
	}

	private async buildCollectionServerArtifact(
		collectionName: string,
		serverOutputFile: string,
		ownedSourcePaths: string[],
	): Promise<void> {
		if (!this.context) {
			return;
		}

		const artifact = await buildCollectionServerModule({
			appConfig: this.context.config,
			artifacts: this.collectionServerArtifacts,
			collectionName,
			sourceFilePath: serverOutputFile,
			ownedSourcePaths,
		});
		this.collectionServerCompiledModules[collectionName] = artifact.outputPath;
	}

	/**
	 * Builds one collection artifact on demand when a server build first resolves it.
	 *
	 * @remarks
	 * Startup only generates the small virtual modules. The expensive MDX bundle is
	 * single-flight and starts after the server is listening, while concurrent Page
	 * builds share the same promise.
	 */
	async ensureCollectionServerArtifact(collectionName: string): Promise<void> {
		if (!this.context) {
			return;
		}

		const artifact = this.collectionServerArtifacts.get(collectionName);
		if (artifact && artifact.invalidationVersion !== this.getServerSourceGeneration()) {
			delete this.collectionServerCompiledModules[collectionName];
		}

		if (this.collectionServerCompiledModules[collectionName]) {
			return;
		}

		const inFlight = this.collectionBuildPromises.get(collectionName);
		if (inFlight) {
			await inFlight;
			if (!this.collectionServerCompiledModules[collectionName]) {
				await this.ensureCollectionServerArtifact(collectionName);
			}
			return;
		}

		const generation = this.collectionGenerations.get(collectionName) ?? 0;
		const serverSourceGeneration = this.getServerSourceGeneration();
		const serverOutputFile = this.collectionServerModules[collectionName];
		if (!serverOutputFile) {
			throw new Error(`Unknown content collection: ${collectionName}`);
		}

		const scanner = this.scanners.get(collectionName);
		const ownedSourcePaths = scanner ? (await scanner.getEntrySources()).map(({ filePath }) => filePath) : [];
		const buildPromise = this.buildCollectionServerArtifact(collectionName, serverOutputFile, ownedSourcePaths)
			.then(() => {
				const changedDuringBuild =
					generation !== (this.collectionGenerations.get(collectionName) ?? 0) ||
					serverSourceGeneration !== this.getServerSourceGeneration();
				if (changedDuringBuild) {
					delete this.collectionServerCompiledModules[collectionName];
				}
			})
			.finally(() => this.collectionBuildPromises.delete(collectionName));
		this.collectionBuildPromises.set(collectionName, buildPromise);
		await buildPromise;
		if (!this.collectionServerCompiledModules[collectionName]) {
			await this.ensureCollectionServerArtifact(collectionName);
		}
	}

	/**
	 * Whether the server modules of this process come from a server graph, so a collection's `/server` module is
	 * inlined in the graph rather than compiled on its own.
	 *
	 * @remarks
	 * The dev server graph sets `AppRuntime.serverGraph`, as `ecopages build` does; a production build that does not
	 * run from one still inlines ({@link shouldBuildPagesUnifiedGraph}).
	 */
	private inlinesServerModules(): boolean {
		if (shouldBuildPagesUnifiedGraph()) return true;
		return this.context !== undefined && requireAppRuntime(this.context.config).serverGraph !== undefined;
	}

	/**
	 * The app module loader's development generation, which advances whenever server source changes.
	 *
	 * @remarks
	 * A compiled collection embeds the modules its entries import, such as a component, so it is stale once the
	 * generation differs from the one it was built at. Core announces no invalidation to Processors.
	 */
	private getServerSourceGeneration(): number {
		return this.context ? requireAppRuntime(this.context.config).moduleLoader.getDevelopmentGeneration() : 0;
	}

	/**
	 * Generates the collection modules and types once, and shares that work between callers.
	 *
	 * @remarks
	 * {@link setup} and every collection resolve call it, so a build that starts before `setup()` waits for the
	 * generated modules instead of finding none. A failed generation is dropped so the next caller retries.
	 */
	private ensureCollectionsGenerated(): Promise<void> {
		this.collectionsGeneration ??= (async () => {
			this.initializeWatchPaths();
			await this.regenerateAllCollections();
		})().catch((error) => {
			this.collectionsGeneration = undefined;
			throw error;
		});
		return this.collectionsGeneration;
	}

	override async setup(): Promise<void> {
		await this.ensureCollectionsGenerated();
		await this.addDevPrewarmPaths();
	}

	/**
	 * Adds the pathnames of collections with `devPrewarm` and a `routePrefix` to the app's `devPrewarmPaths`.
	 *
	 * @remarks
	 * Core renders the list in the background after the server is listening. The entries are read from the
	 * manifests at startup, so an entry created later is not prewarmed until the next start. Existing paths stay,
	 * and a repeated `setup()` adds nothing twice.
	 */
	private async addDevPrewarmPaths(): Promise<void> {
		if (!this.context) {
			return;
		}

		const pathnames: string[] = [];

		for (const [collectionName, definition] of Object.entries(this.getCollectionsConfig())) {
			if (!definition.devPrewarm || !definition.routePrefix) {
				continue;
			}

			const scanner = this.getOrCreateScanner(collectionName);
			const entries = await scanner.getManifest();
			pathnames.push(...buildContentDevPrewarmPathnames(definition, entries));
		}

		const config = this.context.config;
		config.devPrewarmPaths = [...new Set([...(config.devPrewarmPaths ?? []), ...pathnames])];
	}
}

export const contentProcessorPlugin = (
	config: Omit<ProcessorConfig<ContentProcessorConfig>, 'name'>,
): ContentProcessorPlugin => {
	return new ContentProcessorPlugin(config);
};
