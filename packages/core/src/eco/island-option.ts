import type { ComponentIdentity } from '../types/component-identity.ts';
import type { ComponentIsland } from '../types/contracts.ts';

const FORMS =
	"true, { 'on:visible': true }, { 'on:idle': true } or { 'on:interaction': 'mouseenter,focusin' } with event names";

function isIslandOption(island: unknown): island is ComponentIsland {
	if (island === true) return true;
	if (typeof island !== 'object' || island === null) return false;
	const [entry, ...others] = Object.entries(island);
	if (!entry || others.length > 0) return false;
	const [trigger, value] = entry;
	const isText = typeof value === 'string' && value.trim() !== '';
	if (trigger === 'on:interaction') return isText;
	return value === true ? trigger === 'on:idle' || trigger === 'on:visible' : trigger === 'on:visible' && isText;
}

/** @throws When the option is no form of {@link ComponentIsland}, since the Component would never hydrate. */
export function readIslandOption(island: unknown, identity: ComponentIdentity | undefined): ComponentIsland {
	if (isIslandOption(island)) return island;
	throw new TypeError(
		`[ecopages] ${identity?.file ?? 'A component'} has island: ${JSON.stringify(island)}. Use one of: ${FORMS}.`,
	);
}
