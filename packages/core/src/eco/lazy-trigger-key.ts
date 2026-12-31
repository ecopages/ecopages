import type { DependencyLazyTrigger } from '../types/contracts.ts';

/**
 * Creates a stable grouping key for a lazy trigger declaration.
 *
 * @remarks
 * The global injector map uses it as the key of a rule, and the injector reads the trigger kind from its prefix, so
 * every key starts with that kind.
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

	throw new Error(`Unknown lazy trigger kind: ${JSON.stringify(lazy)}`);
}
