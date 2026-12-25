/**
 * What a Component that declares itself an Island (`eco.component({ island })`) cannot do, told instead of failing
 * without a sign.
 *
 * @module
 */
import type { EcoComponent, EcoComponentConfig } from '@ecopages/core';
import { getComponentIdentity } from '@ecopages/core';
import { isDevelopmentRuntime } from '@ecopages/core/integration';
import { Logger } from '@ecopages/logger';
import { ReactRenderError } from './errors.ts';

const appLogger = new Logger('[React]');
const warned = new Set<string>();

/** Says once, in development, that the trigger of an Island does nothing where it renders. */
export function warnIdleTrigger(component: EcoComponent, place: string): void {
	const { island } = component.config ?? {};
	if (typeof island !== 'object' || !isDevelopmentRuntime()) return;
	const message = `${getComponentIdentity(component)?.file} has island: ${JSON.stringify(island)}, which does nothing ${place}: the component loads and hydrates together with what is around it.`;
	if (warned.has(message)) return;
	warned.add(message);
	appLogger.warn(message);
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
	const lost = findLostValue(props, 'props');
	if (lost) {
		throw new ReactRenderError(
			`${name} got ${lost}, which cannot be sent to the browser. Pass strings, numbers, booleans, null, and plain objects or arrays of them, and create functions inside the island.`,
		);
	}
	if (!render.isRoot) {
		throw new ReactRenderError(
			`${name} does not render one root element, so the browser has nothing to hydrate it on. Wrap what it renders in one element.`,
		);
	}
}

/** The first value under `path` that does not survive JSON, described for a message. */
function findLostValue(value: unknown, path: string): string | undefined {
	if (typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') {
		return `a ${typeof value} as ${path}`;
	}
	if (typeof value !== 'object' || value === null) return undefined;
	const prototype: unknown = Object.getPrototypeOf(value);
	if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
		return `a ${value.constructor?.name ?? 'class instance'} as ${path}`;
	}
	if ('$$typeof' in value) return `a React element as ${path}`;
	for (const [key, child] of Object.entries(value)) {
		const lost = findLostValue(child, `${path}.${key}`);
		if (lost) return lost;
	}
	return undefined;
}
