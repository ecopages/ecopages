import { getComponentIdentity } from '@ecopages/core';
import type { EcoComponent } from '@ecopages/core';
import { getServerRenderSubject } from './inside-flight.ts';

/**
 * Refuses a Component of another Integration that a server component or a server function renders.
 *
 * @remarks
 * Such a Component is rendered by putting its markup into the finished HTML of a Page. A Flight render makes no HTML,
 * and a server function has no Page. A server component without Flight output is refused too, so that it does not
 * start to fail when its file gets an island.
 *
 * @throws Inside a server render, when `targetIntegration` is not React.
 */
export function refuseForeignComponent({
	component,
	targetIntegration,
}: {
	component: EcoComponent;
	targetIntegration?: string;
}): void {
	const subject = getServerRenderSubject();
	if (subject === undefined || !targetIntegration || targetIntegration === 'react') return;
	const file = getComponentIdentity(component)?.file ?? 'A Component';
	throw new TypeError(
		`[ecopages] ${file}, a Component of the ${targetIntegration} Integration, cannot render inside ${subject}. A server component and a server function render React Components only. Render it outside, or pass it to the server component as children.`,
	);
}
