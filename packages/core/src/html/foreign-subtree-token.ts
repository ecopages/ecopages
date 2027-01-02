export function getForeignSubtreeTokenPrefix(integrationName: string): string {
	return `__${integrationName}_foreign_subtree__`;
}

/** The token of one Foreign Subtree: `<prefix><scope>__<id>__`, where the scope never holds `__`. */
export function createForeignSubtreeToken(prefix: string, scope: string, id: number): string {
	return `${prefix}${scope}__${id}__`;
}
