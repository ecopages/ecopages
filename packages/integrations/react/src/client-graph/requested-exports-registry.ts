/**
 * Requested-export registry helpers for the client graph boundary.
 */

import { loadTsconfigPathPrefixes, matchesTsconfigPathPrefix } from '@ecopages/core/build';
import type { RequestedExports } from '@ecopages/core/integration/browser-graph';
import { path } from '@ecopages/file-system/path';

export function isBareSpecifier(specifier: string): boolean {
	if (specifier.startsWith('.')) return false;
	if (specifier.startsWith('/')) return false;
	if (specifier.includes('://')) return false;
	return true;
}

export function isProjectAliasSpecifier(specifier: string, projectRoot?: string): boolean {
	if (specifier.startsWith('ecopages:')) {
		return true;
	}

	if (projectRoot) {
		return matchesTsconfigPathPrefix(specifier, loadTsconfigPathPrefixes(projectRoot));
	}

	return false;
}

export function normalizeRequestedExportsKey(pathname: string): string {
	let normalized = pathname.replace(/\.(tsx?|jsx?)$/i, '');
	if (normalized.endsWith('/index')) {
		normalized = normalized.slice(0, -'/index'.length);
	}
	return normalized;
}

/**
 * Resolves a local import specifier into a requested-export registry key.
 *
 * Bare package specifiers and project aliases are intentionally ignored because
 * requested-export propagation is only used for cross-file local reachability.
 *
 * @param importer - Absolute path of the importing module.
 * @param specifier - Raw import or re-export specifier.
 * @returns Registry key for a local dependency, or `undefined` when not applicable.
 */
export function resolveRequestedExportsKey(importer: string, specifier: string): string | undefined {
	if (isBareSpecifier(specifier) || isProjectAliasSpecifier(specifier)) {
		return undefined;
	}

	const resolved = specifier.startsWith('/') ? specifier : path.resolve(path.dirname(importer), specifier);
	return normalizeRequestedExportsKey(resolved);
}

/**
 * Merges newly discovered requested-export rules into the local propagation registry.
 *
 * Once a module is promoted to `'*'`, it stays fully reachable for the remainder
 * of the transform pass.
 *
 * @param registry - Cross-module requested-export registry.
 * @param moduleKey - Normalized local module key.
 * @param rules - Newly observed reachable export rules for the module.
 * @returns Whether the registry changed.
 */
export function mergeRequestedExportRules(
	registry: Map<string, RequestedExports>,
	moduleKey: string,
	rules: Set<string> | '*',
): boolean {
	const existing = registry.get(moduleKey);
	if (existing === '*') return false;
	if (rules === '*') {
		registry.set(moduleKey, '*');
		return true;
	}
	if (!existing) {
		registry.set(moduleKey, new Set(rules));
		return true;
	}
	const size = existing.size;
	for (const rule of rules) {
		existing.add(rule);
	}
	return existing.size !== size;
}
