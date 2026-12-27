/**
 * What a Component that declares itself an Island (`eco.component({ island })`) cannot do, told instead of failing
 * without a sign.
 *
 * @module
 */
import type { EcoComponent, EcoComponentConfig } from '@ecopages/core';
import { getComponentIdentity } from '@ecopages/core';
import { findLostInJson, isDevelopmentRuntime } from '@ecopages/core/integration';
import { Logger } from '@ecopages/logger';
import { ReactRenderError } from './errors.ts';

const appLogger = new Logger('[React]');
const warned = new Set<string>();

function warnOnce(message: string): void {
	if (warned.has(message)) return;
	warned.add(message);
	appLogger.warn(message);
}

/** Says once, in development, that the trigger of an Island does nothing where it renders. */
export function warnIdleTrigger(component: EcoComponent, place: string): void {
	const { island } = component.config ?? {};
	if (typeof island !== 'object' || !isDevelopmentRuntime()) return;
	warnOnce(
		`${getComponentIdentity(component)?.file} has island: ${JSON.stringify(island)}, which does nothing ${place}: the component loads and hydrates together with what is around it.`,
	);
}

/** Says once, in development, that the browser gets a component of another Integration's Page without one of its props. */
export function warnLostProp(config: EcoComponentConfig | undefined, props: Record<string, unknown>): void {
	const lost = isDevelopmentRuntime() ? findLostInJson(props, 'props') : undefined;
	if (!lost) return;
	warnOnce(
		`${getComponentIdentity(config)?.file} got ${lost.what} as ${lost.path}. Inside a component of another Integration it hydrates with props that travel as JSON, which does not keep that. Pass strings, finite numbers, booleans, null, and plain objects or arrays of them.`,
	);
}

/**
 * Fails an Island the browser could not hydrate as the server rendered it.
 *
 * @throws For children, for a root that is not one element, and for a prop JSON would drop or change.
 */
export function assertIsland(
	config: EcoComponentConfig,
	props: Record<string, unknown>,
	render: { hasChildren: boolean; isRoot: boolean },
): void {
	const name = `The island in ${getComponentIdentity(config)?.file ?? 'an unknown file'}`;
	if (render.hasChildren) {
		throw new ReactRenderError(
			`${name} got children, and an island takes none: they would not be in the browser. Render them inside the island, or make only the interactive part of it the island.`,
		);
	}
	const lost = findLostInJson(props, 'props');
	if (lost) {
		const element = /^(.*)\.\$\$typeof$/.exec(lost.path)?.[1];
		const found = element ? `a React element as ${element}` : `${lost.what} as ${lost.path}`;
		throw new ReactRenderError(
			`${name} got ${found}, which cannot be sent to the browser. Pass strings, finite numbers, booleans, null, and plain objects or arrays of them, and create functions inside the island.`,
		);
	}
	if (!render.isRoot) {
		throw new ReactRenderError(
			`${name} does not render one root element, so the browser has nothing to hydrate it on. Wrap what it renders in one element.`,
		);
	}
}

/**
 * Fails a Component of a Page of another Integration that is no Island for want of a root element, and holds one.
 *
 * @throws When `island` is given: nothing would hydrate it.
 */
export function assertSingleRootAroundIsland(component: EcoComponent, island: EcoComponent | undefined): void {
	if (!island) return;
	const outer = getComponentIdentity(component)?.file ?? 'A component';
	throw new ReactRenderError(
		`${outer} renders the island in ${getComponentIdentity(island)?.file} and does not return one root element, so the browser would hydrate neither. Wrap what ${outer} returns in one element.`,
	);
}
