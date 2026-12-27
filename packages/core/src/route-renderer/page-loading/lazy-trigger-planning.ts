import type {
	DependencyLazyTrigger,
	EcoComponent,
	LazyTriggerRule,
	ResolvedLazyTrigger,
} from '../../types/contracts.ts';
import { getComponentIdentity } from '../../eco/component-identity.ts';
import { contentHash } from '../../utils/content-hash.ts';

/**
 * Lazy scripts already normalized onto one trigger and concrete script URL set.
 */
export type ResolvedLazyGroup = {
	lazy: DependencyLazyTrigger;
	scripts: string[];
};

/**
 * Creates a stable grouping key for a lazy trigger declaration.
 */
export function getLazyTriggerKey(lazy: DependencyLazyTrigger): string {
	if (lazy['on:idle'] !== undefined) {
		return 'on:idle';
	}

	if (lazy['on:interaction'] !== undefined) {
		return `on:interaction:${lazy['on:interaction']}`;
	}

	if (lazy['on:visible'] !== undefined) {
		const value = lazy['on:visible'];
		return `on:visible:${value === true ? 'true' : value}`;
	}

	return JSON.stringify(lazy);
}

/**
 * Derives the public lazy-trigger manifest attached to a component config.
 *
 * The generated `triggerId` is stable for the same component file and set of
 * resolved script URLs, independent of declaration order.
 */
export function buildResolvedLazyTriggers(
	config: NonNullable<EcoComponent['config']>,
	groups: ResolvedLazyGroup[],
): ResolvedLazyTrigger[] {
	if (groups.length === 0) return [];

	const componentFile = getComponentIdentity(config)?.file ?? '';
	const sortedUrls = groups
		.flatMap((group) => group.scripts)
		.sort()
		.join(',');
	const triggerId = `eco-trigger-${contentHash(`${componentFile}:${sortedUrls}`, 16)}`;

	const rules: LazyTriggerRule[] = groups.map((group) => {
		const { scripts, lazy } = group;

		if (lazy['on:idle'] !== undefined) {
			return { 'on:idle': { scripts } };
		}
		if (lazy['on:interaction'] !== undefined) {
			return { 'on:interaction': { value: lazy['on:interaction'], scripts } };
		}
		if (lazy['on:visible'] !== undefined) {
			const visibleSelector = lazy['on:visible'];
			if (visibleSelector === true) return { 'on:visible': { scripts } };
			return { 'on:visible': { value: String(visibleSelector), scripts } };
		}
		throw new Error(`Unknown lazy trigger kind: ${JSON.stringify(lazy)}`);
	});

	return [{ triggerId, rules }];
}
