import { fileSystem } from '@ecopages/file-system';
import { PLAIN_CSS_KINDS, type StylesheetKinds } from '../../plugins/stylesheet-kinds.ts';
import type { AssetDefinition, FileStylesheetAsset } from '../../assets/asset-processing-service/index.ts';
import { AssetFactory } from '../../assets/asset-processing-service/index.ts';
import {
	isExternalReference,
	listCssReferences,
} from '../../assets/asset-processing-service/processors/stylesheet/css-scanner.ts';
import { isProductionRuntime } from '../../utils/runtime.ts';
import type { SourceKeys } from '../../utils/source-key.ts';

/**
 * Returns `true` when the asset attributes match the exact shape required for
 * safe page-owned bundling.
 */
function hasOnlyExpectedAttributes(
	attributes: Record<string, string> | undefined,
	expected: Record<string, string>,
): boolean {
	const keys = Object.keys(attributes ?? {});
	const expectedKeys = Object.keys(expected);

	if (keys.length !== expectedKeys.length) {
		return false;
	}

	return expectedKeys.every((key) => attributes?.[key] === expected[key]);
}

/**
 * Rejects stylesheet content that contains relative references which would stop
 * working once multiple files are collapsed into one page-owned bundle.
 */
function isSafeBundledStylesheetContent(content: string): boolean {
	const { references, imports } = listCssReferences(content);
	return references.length === 0 && imports.every((statement) => isExternalReference(statement.specifier));
}

function isBundleableFileStylesheetAsset(dependency: AssetDefinition): dependency is FileStylesheetAsset {
	return dependency.kind === 'stylesheet' && dependency.source === 'file';
}

/**
 * Whether `dependency` has the shape of a stylesheet packaging may bundle, judged from the declaration alone: a head
 * stylesheet, not inline, with only `rel="stylesheet"`, no packaging role, and, for a file, outside a package and not
 * a CSS Module. Packaging then reads a file's content to decide.
 */
function isPlainStylesheet(
	dependency: AssetDefinition,
	stylesheets: StylesheetKinds,
): dependency is Extract<AssetDefinition, { kind: 'stylesheet' }> {
	if (dependency.kind !== 'stylesheet' || dependency.inline || dependency.position === 'body') return false;
	if (dependency.packageRole || !hasOnlyExpectedAttributes(dependency.attributes, { rel: 'stylesheet' }))
		return false;
	if (dependency.source !== 'file') return true;
	return !dependency.fromPackage && !stylesheets.isCssModule(dependency.filepath ?? dependency.sourceKey);
}

/**
 * The stylesheets of `dependencies` in runs of two or more consecutive plain stylesheets, the runs packaging could
 * bundle into a Page stylesheet, found without reading any file.
 */
export function findConsecutivePlainStylesheets(
	dependencies: AssetDefinition[],
	stylesheets: StylesheetKinds = PLAIN_CSS_KINDS,
): AssetDefinition[] {
	const isPlain = (dependency: AssetDefinition) => isPlainStylesheet(dependency, stylesheets);
	return collectContiguousEligibleRuns(dependencies, isPlain).flatMap((run) => run.assets);
}

type PageDependencyPackagingPlan = {
	stylesheetBundles: Map<number, AssetDefinition>;
	bundledStylesheetMembers: Set<number>;
};

/**
 * Returns whether the integration has opted into page-owned asset bundles.
 */
export function shouldBundlePageDependencies(bundlesPageDependencies: boolean): boolean {
	return bundlesPageDependencies;
}

/**
 * @remarks
 * A file stylesheet is read from its file, which this process locates by its source key; one it cannot locate, of
 * a package `ecopages start` never compiled, is left unbundled, as a missing file is.
 */
function createPageDependencyPackagingPlan(
	dependencies: AssetDefinition[],
	keys: SourceKeys,
	stylesheets: StylesheetKinds,
): PageDependencyPackagingPlan | undefined {
	const shouldBundleDependencies = isProductionRuntime();
	const located = new Map<AssetDefinition, string>();

	const bundleableStyles = dependencies
		.filter((dependency) => {
			if (!shouldBundleDependencies) {
				return false;
			}

			if (!isPlainStylesheet(dependency, stylesheets)) return false;

			if (dependency.source === 'content') {
				return isSafeBundledStylesheetContent(dependency.content);
			}

			const filepath = dependency.filepath ?? keys.locate(dependency.sourceKey);
			if (filepath === undefined) return false;

			if (!fileSystem.exists(filepath)) {
				return false;
			}

			located.set(dependency, filepath);
			return isSafeBundledStylesheetContent(fileSystem.readFileSync(filepath));
		})
		.filter(isBundleableFileStylesheetAsset);

	const eligibleStyles = new Set<AssetDefinition>(bundleableStyles);
	const isEligibleStyle = (dependency: AssetDefinition): dependency is FileStylesheetAsset =>
		eligibleStyles.has(dependency);
	const stylesheetBundles = new Map<number, AssetDefinition>();
	const bundledStylesheetMembers = new Set<number>();

	for (const run of collectContiguousEligibleRuns(dependencies, isEligibleStyle)) {
		const bundledStylesheet = AssetFactory.createContentStylesheet({
			content: run.assets.map((dependency) => fileSystem.readFileSync(located.get(dependency)!)).join('\n'),
			position: 'head',
			attributes: { rel: 'stylesheet' },
			packageRole: 'page-style',
			bundledSourceFilepaths: run.assets.map((dependency) => located.get(dependency)!),
		});
		stylesheetBundles.set(run.startIndex, bundledStylesheet);
		for (let index = run.startIndex; index < run.startIndex + run.assets.length; index += 1) {
			bundledStylesheetMembers.add(index);
		}
	}

	if (stylesheetBundles.size === 0) {
		return undefined;
	}

	return {
		stylesheetBundles,
		bundledStylesheetMembers,
	};
}

function collectContiguousEligibleRuns<T extends AssetDefinition>(
	dependencies: AssetDefinition[],
	isEligible: (dependency: AssetDefinition) => dependency is T,
): Array<{ startIndex: number; assets: T[] }> {
	const runs: Array<{ startIndex: number; assets: T[] }> = [];
	let startIndex: number | undefined;
	let assets: T[] = [];

	for (const [index, dependency] of dependencies.entries()) {
		if (isEligible(dependency)) {
			startIndex ??= index;
			assets.push(dependency);
			continue;
		}

		if (assets.length > 1 && startIndex !== undefined) runs.push({ startIndex, assets });
		startIndex = undefined;
		assets = [];
	}

	if (assets.length > 1 && startIndex !== undefined) runs.push({ startIndex, assets });
	return runs;
}

function applyPageDependencyPackagingPlan(
	dependencies: AssetDefinition[],
	plan: PageDependencyPackagingPlan,
): AssetDefinition[] {
	const unifiedDependencies: AssetDefinition[] = [];

	for (const [index, dependency] of dependencies.entries()) {
		const stylesheetBundle = plan.stylesheetBundles.get(index);
		if (stylesheetBundle) {
			unifiedDependencies.push(stylesheetBundle);
			continue;
		}
		if (plan.bundledStylesheetMembers.has(index)) continue;

		unifiedDependencies.push(dependency);
	}

	return unifiedDependencies;
}

/**
 * Rewrites eligible flat dependency declarations into page-owned stylesheet bundles.
 *
 * Only consecutive stylesheets with the default attribute shape and without explicit packaging roles are
 * collapsed so integration-specific or custom-attribute assets keep their declared order. A Browser Script is
 * never merged: each is an entry of the app-wide browser build, whose chunks the entries already share. A CSS Module is
 * never collapsed: the bundle concatenates the stylesheet sources and processes the result as one plain stylesheet,
 * which would leave its classes unscoped, so it stays a link of its own, scoped by the Processor.
 */
export function packagePageDependencies(
	dependencies: AssetDefinition[],
	bundlesPageDependencies: boolean,
	keys: SourceKeys,
	stylesheets: StylesheetKinds = PLAIN_CSS_KINDS,
): AssetDefinition[] {
	if (!shouldBundlePageDependencies(bundlesPageDependencies)) {
		return dependencies;
	}

	const plan = createPageDependencyPackagingPlan(dependencies, keys, stylesheets);
	if (!plan) {
		return dependencies;
	}

	return applyPageDependencyPackagingPlan(dependencies, plan);
}
