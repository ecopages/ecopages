export function getForeignSubtreeTokenPrefix(integrationName: string): string {
	return `__${integrationName}_foreign_subtree__`;
}

/**
 * Every token in some markup, of any Integration: {@link getForeignSubtreeTokenPrefix}, the scope of the render, which
 * never holds `__`, the id and `__`.
 */
export const FOREIGN_SUBTREE_TOKENS = /__[^\s<>"']+?_foreign_subtree__(?:(?!__)[^\s<>"'])+__\d+__/g;
