import type { InteractionEvent } from '@ecopages/scripts-injector/types';
import type { ComponentIdentity } from '../types/component-identity.ts';
import type { ComponentIsland } from '../types/contracts.ts';

const FORMS =
	"true, { 'on:visible': true }, { 'on:visible': '200px' } with a margin, { 'on:idle': true } or { 'on:interaction': 'mouseenter,focusin' } with event names";

const INTERACTION_EVENTS: Record<InteractionEvent, true> = {
	click: true,
	dblclick: true,
	mousedown: true,
	mouseup: true,
	mouseenter: true,
	mouseleave: true,
	mousemove: true,
	mouseover: true,
	mouseout: true,
	touchstart: true,
	touchend: true,
	touchmove: true,
	touchcancel: true,
	keydown: true,
	keypress: true,
	keyup: true,
	focus: true,
	blur: true,
	focusin: true,
	focusout: true,
	input: true,
	change: true,
	submit: true,
	scroll: true,
	resize: true,
};

/** The first name in the comma-separated `names` that is no event a trigger can wait for. */
function findUnknownEvent(names: string): string | undefined {
	return names
		.split(',')
		.map((name) => name.trim())
		.find((name) => !Object.hasOwn(INTERACTION_EVENTS, name));
}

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

/**
 * @throws When the option is no form of {@link ComponentIsland} or waits for an unknown event, since the Component would
 * never hydrate.
 */
export function readIslandOption(island: unknown, identity: ComponentIdentity | undefined): ComponentIsland {
	const file = identity?.file ?? 'A component';
	if (isIslandOption(island)) {
		const names = island === true ? undefined : island['on:interaction'];
		const unknown = names === undefined ? undefined : findUnknownEvent(names);
		if (unknown === undefined) return island;
		throw new TypeError(
			`[ecopages] ${file} waits for the unknown event ${JSON.stringify(unknown)} in island: ${JSON.stringify(island)}. Use one or more of: ${Object.keys(INTERACTION_EVENTS).join(', ')}.`,
		);
	}
	throw new TypeError(`[ecopages] ${file} has island: ${JSON.stringify(island)}. Use one of: ${FORMS}.`);
}
