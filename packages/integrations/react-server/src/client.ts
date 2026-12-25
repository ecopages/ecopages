/**
 * What a client component imports.
 *
 * @module
 */

import { useContext } from 'react';
import { PartRefreshContext, type PartRefresh } from './runtime/part-context.ts';

export { ServerFunctionError } from './runtime/server-function-error.ts';
export type { PartRefresh } from './runtime/part-context.ts';

/**
 * The refresh of the server part around the component that calls it.
 *
 * @throws When no part is around it, or when that part declares no `refresh`.
 */
export function useRefresh(): PartRefresh {
	const part = useContext(PartRefreshContext);
	if (part) return part;
	throw new Error(
		'useRefresh() found no server part to refresh. Use it in an island a serverComponent({ refresh }) renders, on a Page that hydrates (with a router or explicitGraph): elsewhere each island is a tree of its own.',
	);
}
