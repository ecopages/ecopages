import type { DependencyLazyTrigger, LazyTriggerRule, ResolvedLazyTrigger } from '../types/contracts.ts';
import { getLazyTriggerKey } from './lazy-trigger-key.ts';

type GlobalInjectorRule = { value?: string; scripts: string[] };

type GlobalInjectorEntry = Record<string, GlobalInjectorRule>;

type GlobalInjectorMap = Record<string, GlobalInjectorEntry>;

function readRule(rule: LazyTriggerRule): GlobalInjectorRule & { lazy: DependencyLazyTrigger } {
	if ('on:idle' in rule) {
		return { lazy: { 'on:idle': true }, scripts: rule['on:idle'].scripts };
	}

	if ('on:interaction' in rule) {
		const { value, scripts } = rule['on:interaction'];
		return { lazy: { 'on:interaction': value }, value, scripts };
	}

	const { value, scripts } = rule['on:visible'];
	return { lazy: { 'on:visible': value ?? true }, ...(value ? { value } : {}), scripts };
}

/**
 * Converts a flat list of resolved triggers into the map structure consumed
 * by the `initGlobalInjector` bootstrap.
 *
 * @remarks
 * A `triggerId` holds one rule per trigger kind and value, so two interaction triggers stay apart. Rules of the same
 * id and trigger are merged, and their script lists deduplicated.
 */
function buildGlobalInjectorMap(triggers: ResolvedLazyTrigger[]): GlobalInjectorMap {
	const map: GlobalInjectorMap = {};

	for (const { triggerId, rules } of triggers) {
		const entry: GlobalInjectorEntry = map[triggerId] ?? {};

		for (const rule of rules) {
			const { lazy, value, scripts } = readRule(rule);
			const key = getLazyTriggerKey(lazy);
			entry[key] = {
				...(value !== undefined ? { value } : {}),
				scripts: Array.from(new Set([...(entry[key]?.scripts ?? []), ...scripts])),
			};
		}

		if (Object.keys(entry).length > 0) {
			map[triggerId] = entry;
		}
	}

	return map;
}

/**
 * Serializes resolved lazy triggers into a JSON string safe for embedding
 * inside an inline `<script type="ecopages/global-injector-map">` tag.
 *
 * The `</script` sequence is escaped because an unescaped occurrence in inline
 * script content causes the HTML parser to close the script tag prematurely,
 * breaking page rendering. `JSON.stringify` does not perform this escape by
 * default, so a targeted replacement is applied after serialization.
 */
export function buildGlobalInjectorMapScript(triggers: ResolvedLazyTrigger[]): string {
	const map = buildGlobalInjectorMap(triggers);
	return JSON.stringify(map).replace(/<\/script/gi, '<\\/script');
}
