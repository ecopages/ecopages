import { path } from '@ecopages/file-system/path';
import type { SourceKeys } from '../../../utils/source-key.ts';
import { contentHash } from '../../../utils/content-hash.ts';
import type { PageBrowserGraphContribution, PageBrowserGraphResult } from '../../../types/contracts.ts';
import type { AssetDefinition, ProcessedAsset } from '../../../assets/asset-processing-service/assets.types.ts';
import { appLogger } from '../../../global/app-logger.ts';
import {
	BuildInputDependencyIndex,
	type BuildInputBinding,
} from '../../../build/cache/build-input-dependency-index.ts';

function graphBinding(key: string): BuildInputBinding {
	return { consumer: 'page-browser-graph', key };
}

export type GraphPolicy = 'development' | 'production';

export type GraphKey = {
	integrationName: string;
	routeFile: string;
	dependencyInstanceKey: string;
	entryFingerprint: string;
	policy: GraphPolicy;
};

export type GraphRecord = {
	key: GraphKey;
	result: PageBrowserGraphResult;
	dependencyPaths: ReadonlySet<string>;
	committedAt: number;
	generation: number;
};

export type GraphBuildResult = {
	result: PageBrowserGraphResult;
	dependencyPaths: ReadonlySet<string>;
	/**
	 * @remarks
	 * When false, the build result is returned to callers but not committed to the session cache.
	 */
	cacheable?: boolean;
};

function serializeGraphKey(key: GraphKey): string {
	return JSON.stringify([
		'graph',
		key.policy,
		key.integrationName,
		key.routeFile,
		key.dependencyInstanceKey,
		key.entryFingerprint,
	]);
}

function normalizeDependencyPath(filePath: string): string {
	return path.resolve(filePath);
}

function parseSerializedGraphKey(serializedKey: string): GraphKey | undefined {
	let parsed: unknown;
	try {
		parsed = JSON.parse(serializedKey);
	} catch {
		return undefined;
	}
	if (
		!Array.isArray(parsed) ||
		parsed.length !== 6 ||
		parsed[0] !== 'graph' ||
		typeof parsed[1] !== 'string' ||
		typeof parsed[2] !== 'string' ||
		typeof parsed[3] !== 'string' ||
		typeof parsed[4] !== 'string' ||
		typeof parsed[5] !== 'string'
	) {
		return undefined;
	}

	const [, policy, integrationName, routeFile, dependencyInstanceKey, entryFingerprint] = parsed;

	if (policy !== 'development' && policy !== 'production') {
		return undefined;
	}

	return {
		policy,
		integrationName,
		routeFile,
		dependencyInstanceKey,
		entryFingerprint,
	};
}

/**
 * Session-local Page Browser Graph cache with precise dependency invalidation.
 */
export class SessionPageBrowserGraphCache {
	private readonly records = new Map<string, GraphRecord>();
	private readonly inFlight = new Map<string, Promise<PageBrowserGraphResult | undefined>>();
	private readonly inFlightDependencyPaths = new Map<string, ReadonlySet<string>>();
	private readonly inFlightGenerations = new Map<string, number>();
	private readonly inputIndex: BuildInputDependencyIndex;
	private readonly graphGenerations = new Map<string, number>();
	private buildCount = 0;

	constructor(inputIndex: BuildInputDependencyIndex = new BuildInputDependencyIndex()) {
		this.inputIndex = inputIndex;
	}

	private graphKeysFor(filePath: string): Set<string> {
		return new Set(this.inputIndex.resolveKeys('page-browser-graph', filePath));
	}

	private bindGraphPaths(key: string, paths: Iterable<string>): void {
		this.inputIndex.add(graphBinding(key), [...paths]);
	}

	private unbindGraphPaths(key: string, paths: Iterable<string>): void {
		this.inputIndex.remove(graphBinding(key), [...paths]);
	}

	/**
	 * Page Browser Graph compilations in this dev-server session.
	 */
	getBuildCount(): number {
		return this.buildCount;
	}

	getGraphByRoute(
		integrationName: string,
		routeFile: string,
		policy: GraphPolicy,
		dependencyInstanceKey = '',
	): PageBrowserGraphResult | undefined {
		const normalizedRoute = normalizeDependencyPath(routeFile);
		for (const record of this.records.values()) {
			if (
				record.key.integrationName === integrationName &&
				record.key.policy === policy &&
				normalizeDependencyPath(record.key.routeFile) === normalizedRoute &&
				record.key.dependencyInstanceKey === dependencyInstanceKey
			) {
				return record.result;
			}
		}

		return undefined;
	}

	getDependencyPathsByRoute(
		integrationName: string,
		routeFile: string,
		policy: GraphPolicy,
		dependencyInstanceKey = '',
	): ReadonlySet<string> | undefined {
		const normalizedRoute = normalizeDependencyPath(routeFile);
		for (const record of this.records.values()) {
			if (
				record.key.integrationName === integrationName &&
				record.key.policy === policy &&
				normalizeDependencyPath(record.key.routeFile) === normalizedRoute &&
				record.key.dependencyInstanceKey === dependencyInstanceKey
			) {
				return record.dependencyPaths;
			}
		}

		return undefined;
	}

	resolveGraph(
		key: GraphKey,
		provisionalDependencyPaths: ReadonlySet<string>,
		build: () => Promise<GraphBuildResult | undefined>,
		options: { reuseCachedResult?: boolean } = {},
	): Promise<PageBrowserGraphResult | undefined> {
		if (options.reuseCachedResult === false) {
			return this.buildGraphWithoutCaching(build);
		}

		const serializedKey = serializeGraphKey(key);

		const cached = this.records.get(serializedKey);
		if (cached) {
			return Promise.resolve(cached.result);
		}

		const pending = this.inFlight.get(serializedKey);
		if (pending) {
			return pending;
		}

		const buildGeneration = this.bumpGraphGeneration(serializedKey);
		this.inFlightDependencyPaths.set(serializedKey, provisionalDependencyPaths);
		this.inFlightGenerations.set(serializedKey, buildGeneration);
		this.bindDependencyPaths(serializedKey, provisionalDependencyPaths);
		const buildPromise = this.runGraphBuild(serializedKey, key, buildGeneration, build);
		this.inFlight.set(serializedKey, buildPromise);
		return buildPromise;
	}

	private async buildGraphWithoutCaching(
		build: () => Promise<GraphBuildResult | undefined>,
	): Promise<PageBrowserGraphResult | undefined> {
		this.buildCount += 1;
		return (await build())?.result;
	}

	invalidateByFilePath(filePath: string): number {
		const normalizedFilePath = normalizeDependencyPath(filePath);
		const affectedKeys = this.graphKeysFor(normalizedFilePath);
		let invalidated = 0;

		for (const serializedKey of affectedKeys) {
			invalidated += this.invalidateSerializedGraphKey(serializedKey);
		}

		for (const serializedKey of this.inFlight.keys()) {
			const identity = parseSerializedGraphKey(serializedKey);
			if (!identity) {
				continue;
			}

			if (normalizeDependencyPath(identity.routeFile) !== normalizedFilePath) {
				continue;
			}

			if (affectedKeys.has(serializedKey)) {
				continue;
			}

			invalidated += this.invalidateSerializedGraphKey(serializedKey);
		}

		if (invalidated > 0) {
			appLogger.debug(
				`[PageBrowserGraphSession] invalidated ${invalidated} graph record(s) for ${normalizedFilePath}`,
			);
		}

		return invalidated;
	}

	invalidateRoute(integrationName: string, routeFile: string): void {
		const normalizedRoute = normalizeDependencyPath(routeFile);
		for (const [serializedKey, record] of this.records) {
			if (record.key.integrationName !== integrationName) {
				continue;
			}

			if (normalizeDependencyPath(record.key.routeFile) !== normalizedRoute) {
				continue;
			}

			this.invalidateSerializedGraphKey(serializedKey);
		}
	}

	invalidateByRouteFile(routeFile: string): void {
		const normalizedRoute = normalizeDependencyPath(routeFile);
		for (const [serializedKey, record] of this.records) {
			if (normalizeDependencyPath(record.key.routeFile) !== normalizedRoute) {
				continue;
			}

			this.invalidateSerializedGraphKey(serializedKey);
		}
	}

	exportRecords(policy: GraphPolicy): GraphRecord[] {
		return [...this.records.values()].filter((record) => record.key.policy === policy);
	}

	clearPolicyRecords(policy: GraphPolicy): void {
		for (const [serializedKey, record] of this.records) {
			if (record.key.policy !== policy) {
				continue;
			}

			this.unbindGraphPaths(serializeGraphKey(record.key), record.dependencyPaths);
			this.records.delete(serializedKey);
			this.inFlight.delete(serializedKey);
			const inFlightDependencyPaths = this.inFlightDependencyPaths.get(serializedKey);
			if (inFlightDependencyPaths) {
				this.unbindDependencyPaths(serializedKey, inFlightDependencyPaths);
				this.inFlightDependencyPaths.delete(serializedKey);
			}
			this.inFlightGenerations.delete(serializedKey);
			this.graphGenerations.delete(serializedKey);
		}
	}

	private pruneStaleRouteRecords(key: GraphKey): void {
		const normalizedRoute = normalizeDependencyPath(key.routeFile);
		for (const [serializedKey, record] of this.records) {
			if (record.key.integrationName !== key.integrationName) {
				continue;
			}

			if (normalizeDependencyPath(record.key.routeFile) !== normalizedRoute) {
				continue;
			}

			if (record.key.dependencyInstanceKey !== key.dependencyInstanceKey) {
				continue;
			}

			if (record.key.entryFingerprint === key.entryFingerprint && record.key.policy === key.policy) {
				continue;
			}

			this.invalidateSerializedGraphKey(serializedKey);
		}
	}

	private bumpGraphGeneration(serializedKey: string): number {
		const next = (this.graphGenerations.get(serializedKey) ?? 0) + 1;
		this.graphGenerations.set(serializedKey, next);
		return next;
	}

	private invalidateSerializedGraphKey(serializedKey: string): number {
		const record = this.records.get(serializedKey);
		if (record) {
			this.unbindGraphPaths(serializeGraphKey(record.key), record.dependencyPaths);
			this.records.delete(serializedKey);
		}

		const inFlightDependencyPaths = this.inFlightDependencyPaths.get(serializedKey);
		if (inFlightDependencyPaths) {
			this.unbindDependencyPaths(serializedKey, inFlightDependencyPaths);
			this.inFlightDependencyPaths.delete(serializedKey);
		}

		const hadInFlightBuild = this.inFlight.delete(serializedKey);
		this.inFlightGenerations.delete(serializedKey);
		this.bumpGraphGeneration(serializedKey);
		return record || hadInFlightBuild ? 1 : 0;
	}

	private async runGraphBuild(
		serializedKey: string,
		key: GraphKey,
		buildGeneration: number,
		build: () => Promise<GraphBuildResult | undefined>,
	): Promise<PageBrowserGraphResult | undefined> {
		try {
			this.buildCount += 1;
			const buildResult = await build();
			if (!buildResult) {
				return undefined;
			}

			if (!this.canCommitGraphBuild(serializedKey, buildGeneration)) {
				const existing = this.records.get(serializedKey);
				return existing?.result;
			}

			if (buildResult.cacheable === false) {
				this.releaseInFlightDependencyPaths(serializedKey, buildGeneration);
				return buildResult.result;
			}

			this.releaseInFlightDependencyPaths(serializedKey, buildGeneration);
			this.pruneStaleRouteRecords(key);

			const previous = this.records.get(serializedKey);
			if (previous) {
				this.unbindGraphPaths(serializeGraphKey(previous.key), previous.dependencyPaths);
			}

			const record: GraphRecord = {
				key,
				result: buildResult.result,
				dependencyPaths: buildResult.dependencyPaths,
				committedAt: Date.now(),
				generation: buildGeneration,
			};
			this.records.set(serializedKey, record);
			this.bindGraphPaths(serializeGraphKey(record.key), record.dependencyPaths);
			return record.result;
		} catch (error) {
			return Promise.reject(error);
		} finally {
			this.clearInFlightBuild(serializedKey, buildGeneration);
		}
	}

	private canCommitGraphBuild(serializedKey: string, buildGeneration: number): boolean {
		return this.graphGenerations.get(serializedKey) === buildGeneration;
	}

	private bindDependencyPaths(serializedKey: string, dependencyPaths: ReadonlySet<string>): void {
		this.bindGraphPaths(serializedKey, dependencyPaths);
	}

	private unbindDependencyPaths(serializedKey: string, dependencyPaths: ReadonlySet<string>): void {
		this.unbindGraphPaths(serializedKey, dependencyPaths);
	}

	private clearInFlightBuild(serializedKey: string, buildGeneration: number): void {
		if (this.inFlightGenerations.get(serializedKey) !== buildGeneration) {
			return;
		}

		this.releaseInFlightDependencyPaths(serializedKey, buildGeneration);
		this.inFlight.delete(serializedKey);
		this.inFlightGenerations.delete(serializedKey);
	}

	private releaseInFlightDependencyPaths(serializedKey: string, buildGeneration: number): void {
		if (this.inFlightGenerations.get(serializedKey) !== buildGeneration) {
			return;
		}

		const dependencyPaths = this.inFlightDependencyPaths.get(serializedKey);
		if (!dependencyPaths) {
			return;
		}

		this.unbindDependencyPaths(serializedKey, dependencyPaths);
		this.inFlightDependencyPaths.delete(serializedKey);
	}
}

/**
 * Builds a stable fingerprint from declared browser-entry dependencies and assets.
 */
export function createPageBrowserGraphEntryFingerprint(contribution: PageBrowserGraphContribution): string {
	const descriptors = [
		...(contribution.dependencies ?? []).map((dependency) =>
			JSON.stringify([
				describeAssetDependency(dependency),
				dependency.kind === 'script' ? dependency.requiredElementAttribute : undefined,
			]),
		),
		...(contribution.assets ?? []).map((asset) => describeProcessedAsset(asset)),
	].sort((left, right) => left.localeCompare(right));

	return descriptors.join('|') || 'empty';
}

/**
 * Collects dependency paths used for graph invalidation.
 */
/**
 * The files whose edit invalidates a route's browser graph.
 *
 * @remarks
 * A source key this process cannot locate names a file it never compiled, which no edit reaches
 * ({@link SourceKeys.locate}).
 */
export function collectPageBrowserGraphDependencyPaths(
	routeFile: string,
	contribution: PageBrowserGraphContribution,
	processedAssets: ProcessedAsset[],
	keys: SourceKeys,
): ReadonlySet<string> {
	const dependencyPaths = new Set<string>([normalizeDependencyPath(routeFile)]);
	const addKey = (sourceKey: string) => {
		const file = keys.locate(sourceKey);
		if (file !== undefined) dependencyPaths.add(normalizeDependencyPath(file));
	};

	for (const dependency of contribution.dependencies ?? []) {
		if (dependency.source !== 'file') continue;
		if (dependency.filepath !== undefined) dependencyPaths.add(normalizeDependencyPath(dependency.filepath));
		else addKey(dependency.sourceKey);
	}

	for (const asset of processedAssets) {
		if (asset.sourceKey) addKey(asset.sourceKey);
		for (const sourceKey of asset.bundledSourceKeys ?? []) addKey(sourceKey);
	}

	for (const watchPath of contribution.watchPaths ?? []) {
		dependencyPaths.add(normalizeDependencyPath(watchPath));
	}

	return dependencyPaths;
}

function describeProcessedAsset(asset: ProcessedAsset): string {
	const filepath = asset.filepath ?? '';
	const sourceKey = asset.sourceKey ?? '';
	const srcUrl = asset.srcUrl ?? '';
	const content = typeof asset.content === 'string' ? asset.content : '';
	const contentDigest = content ? contentHash(content) : '';
	const attributes = Object.entries(asset.attributes ?? {}).sort(([left], [right]) => left.localeCompare(right));
	const groupedBundle = asset.groupedBundle ? [asset.groupedBundle.id, asset.groupedBundle.entryName] : undefined;
	const bundledSourceKeys = [...(asset.bundledSourceKeys ?? [])].sort((left, right) => left.localeCompare(right));
	return JSON.stringify([
		'asset',
		asset.kind,
		filepath,
		sourceKey,
		srcUrl,
		contentDigest,
		asset.position ?? '',
		attributes,
		asset.inline ?? false,
		asset.excludeFromHtml ?? false,
		asset.requiredElementAttribute ?? null,
		asset.packageRole ?? '',
		groupedBundle,
		bundledSourceKeys,
	]);
}

function describeAssetDependency(dependency: AssetDefinition): string {
	switch (dependency.source) {
		case 'file':
			return `file:${dependency.filepath}`;
		case 'node-module':
			return `module:${dependency.importPath}`;
		case 'content': {
			const content = typeof dependency.content === 'string' ? dependency.content : '';
			const contentDigest = contentHash(content, 12);
			const name = 'name' in dependency && typeof dependency.name === 'string' ? dependency.name : '';
			return `content:${dependency.kind}:${name}:${contentDigest}`;
		}
		default: {
			const exhaustive: never = dependency;
			return String(exhaustive);
		}
	}
}
