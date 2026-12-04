import type { DependencyLazyTrigger, EcoComponentScriptEntry } from '../../types/contracts.ts';
import type { AssetDefinition } from '../../assets/asset-processing-service/index.ts';
import { APP_BROWSER_CLIENT_BUNDLE_ID, AssetFactory } from '../../assets/asset-processing-service/index.ts';
import { contentHash } from '../../utils/content-hash.ts';
import { toRootRelativePath } from '../../utils/root-relative-path.ts';
import { getLazyTriggerKey } from './lazy-trigger-planning.ts';
import { createModuleScriptAttributes, resolveDeclaredPath } from './declared-asset-collection.ts';

type LazyScriptRef = {
	lazyKey: string;
	fallbackUrl?: string;
};

/** The lazy scripts of one component that share a trigger. */
export type LazyGroup = {
	lazy: DependencyLazyTrigger;
	scripts: LazyScriptRef[];
};

/**
 * One lazy script a component declares.
 *
 * @remarks
 * Its client entry is named for the Integration that owns the component, which collection supplies, so the
 * entry is created then from `entryHash`.
 */
export type DeclaredLazyScript = LazyScriptRef & {
	lazy: DependencyLazyTrigger;
	/** Dedupes the entry within a collection pass. */
	key: string;
	entryHash: string;
	createAsset(entryName: string): AssetDefinition;
};

type DeclareLazyScriptEntriesOptions = {
	scriptEntries: Array<string | EcoComponentScriptEntry>;
	rootDir: string;
	componentFile: string;
	componentDir: string;
	resolveLazyScripts: (componentDir: string, scripts: string[]) => string;
	lazyScriptMissingSrcMessage: string;
};

function declareFileLazyScript(
	entry: EcoComponentScriptEntry & { lazy: DependencyLazyTrigger },
	options: DeclareLazyScriptEntriesOptions,
): DeclaredLazyScript {
	const { lazy, attributes } = entry;
	if (!entry.src || entry.content !== undefined) throw new Error(options.lazyScriptMissingSrcMessage);

	const importPath = resolveDeclaredPath(options.componentDir, entry.src);
	const sourceKey = toRootRelativePath(options.rootDir, importPath);
	const triggerKey = getLazyTriggerKey(lazy);
	const lazyKey = `lazy:${contentHash(`${sourceKey}:${triggerKey}`, 16)}`;
	return {
		lazy,
		lazyKey,
		fallbackUrl: options.resolveLazyScripts(options.componentDir, [entry.src]).split(',')[0] ?? '',
		key: `lazy:entry:file:${triggerKey}:${importPath}:${JSON.stringify(attributes ?? {})}`,
		entryHash: contentHash(`${sourceKey}:${triggerKey}`, 16),
		createAsset: (entryName) =>
			AssetFactory.createFileScript({
				filepath: importPath,
				name: entryName,
				position: 'head',
				excludeFromHtml: true,
				bundle: true,
				groupedBundle: { id: APP_BROWSER_CLIENT_BUNDLE_ID, entryName },
				attributes: { ...createModuleScriptAttributes(attributes), 'data-eco-lazy-key': lazyKey },
			}),
	};
}

/**
 * Normalizes a component's lazy script declarations into hidden app browser client entries.
 *
 * @remarks
 * Each entry carries a `data-eco-lazy-key`, from its source and its trigger, so it does not depend on declaration order.
 */
export function declareLazyScriptEntries(options: DeclareLazyScriptEntriesOptions): DeclaredLazyScript[] {
	const declared: DeclaredLazyScript[] = [];
	for (const entry of options.scriptEntries) {
		if (typeof entry !== 'object' || entry === null || !entry.lazy) continue;
		const lazyEntry = entry as EcoComponentScriptEntry & { lazy: DependencyLazyTrigger };
		declared.push(declareFileLazyScript(lazyEntry, options));
	}
	return declared;
}
