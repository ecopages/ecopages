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
			`${name} got ${lost}, which cannot be sent to the browser. Pass strings, finite numbers, booleans, null, and plain objects or arrays of them, and create functions inside the island.`,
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

/** Describes `value` itself when JSON loses or changes it. */
function describeLostValue(value: unknown): string | undefined {
	if (typeof value === 'number') return Number.isFinite(value) ? undefined : `${value}`;
	if (typeof value === 'function' || typeof value === 'symbol' || typeof value === 'bigint') {
		return `a ${typeof value}`;
	}
	if (typeof value !== 'object' || value === null) return undefined;
	const prototype: unknown = Object.getPrototypeOf(value);
	if (!Array.isArray(value) && prototype !== Object.prototype && prototype !== null) {
		return `a ${value.constructor?.name ?? 'class instance'}`;
	}
	return '$$typeof' in value ? 'a React element' : undefined;
}

/**
 * The first value under `path` that does not survive JSON, described for a message.
 *
 * @param around - The objects that hold `value`, to find one that holds itself.
 */
function findLostValue(value: unknown, path: string, around: readonly object[] = []): string | undefined {
	const lost = describeLostValue(value);
	if (lost) return `${lost} as ${path}`;
	if (typeof value !== 'object' || value === null) return undefined;
	if (around.includes(value)) return `an object that holds itself as ${path}`;
	const holders = [...around, value];
	if (!Array.isArray(value)) return findFirstLost(Object.entries(value), path, holders);
	const gap = value.findIndex((entry) => entry === undefined);
	return gap >= 0 ? `undefined in an array as ${path}.${gap}` : findFirstLost(value.entries(), path, holders);
}

function findFirstLost(
	entries: Iterable<[number | string, unknown]>,
	path: string,
	around: readonly object[],
): string | undefined {
	for (const [key, child] of entries) {
		const lost = findLostValue(child, `${path}.${key}`, around);
		if (lost) return lost;
	}
	return undefined;
}
