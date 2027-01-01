/**
 * The element around each root of a framework, which tells the browser by itself what to hydrate in it.
 *
 * @remarks
 * One static script hydrates every root, so a Page needs no inline script of its own and a content security policy
 * needs no exception for it. Nothing under `root/` knows Solid: how a root renders and hydrates is the caller's.
 *
 * @module
 */

export const ROOT_TAG = 'eco-solid-root';

/** On a root whose hydration started. */
export const HYDRATED_ATTRIBUTE = 'data-eco-hydrated';

/** On every root. */
export const ROOT_KIND_ATTRIBUTE = 'data-eco-root-kind';

/** The module URL of a root that hydrates with the page, or whose trigger fired. */
export const ROOT_MODULE_ATTRIBUTE = 'data-eco-root-module';

/**
 * What a root with a trigger has in place of {@link ROOT_MODULE_ATTRIBUTE} until it fires, so nothing preloads or
 * hydrates it before.
 */
export const LATE_ROOT_MODULE_ATTRIBUTE = 'data-eco-late-root-module';

/** On a root the visitor used while it waited, whose events were put aside for its hydration. */
export const USED_ROOT_ATTRIBUTE = 'data-eco-used-root';

/**
 * On a root with a trigger whose code failed to load: the time, as `performance.now()` gives it, after which the
 * clicks on it count again.
 */
export const FAILED_LOAD_ATTRIBUTE = 'data-eco-failed-load';

/** The trigger of a root as JSON. */
export const LATE_ROOT_TRIGGER_ATTRIBUTE = 'data-eco-late-root-trigger';

/** On a Page the client router runs: its options as JSON. */
export const ROUTER_ATTRIBUTE = 'data-eco-root-router';

const ATTRIBUTES = {
	kind: ROOT_KIND_ATTRIBUTE,
	moduleUrl: ROOT_MODULE_ATTRIBUTE,
	componentId: 'data-eco-root-component',
	renderId: 'data-eco-root-render',
	payload: 'data-eco-root-payload',
} as const;

/** The props the browser renders a root with again, as JSON keeps them. */
export type RootPayload = {
	props: Record<string, unknown>;
	/** The props of each Layout around a Page, outer to inner. */
	layouts?: Record<string, unknown>[];
	/** Whether the component got children, which are server HTML and no part of `props`. */
	hasChildren?: true;
};

export type Root = {
	/** A Page renders inside its Layouts, a Component alone. */
	kind: 'page' | 'component';
	/** The browser module that exports the component. */
	moduleUrl: string;
	/** The identity id of the component, which finds it among the exports of its module. */
	componentId: string;
	/** What the ids of the server render start with. */
	renderId: string;
	payload: RootPayload;
};

/** Base64 of the UTF-8 JSON, since `btoa` takes Latin-1 only. */
function encodePayload(payload: RootPayload): string {
	let binary = '';
	for (const byte of new TextEncoder().encode(JSON.stringify(payload))) binary += String.fromCharCode(byte);
	return btoa(binary);
}

function decodePayload(encoded: string): RootPayload {
	const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0));
	return JSON.parse(new TextDecoder().decode(bytes)) as RootPayload;
}

function escapeAttribute(value: string): string {
	return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;');
}

/**
 * The markup before and after the server HTML of `root`.
 *
 * @param options.trigger - What the root waits for before its code loads. Without one it hydrates with the page.
 * @param options.router - The options of the client router that runs the Page.
 * @param options.host - The Island Host attributes of the root. It carries them itself, since `modulepreload` links
 * follow it and core applies root attributes only to markup with one root element.
 */
export function renderRootElement(
	root: Root,
	{ trigger, router, host }: { trigger?: object; router?: object; host?: Record<string, string> } = {},
): { open: string; close: string } {
	const { kind, moduleUrl, componentId, renderId, payload } = root;
	const attributes = Object.entries({
		[ATTRIBUTES.kind]: kind,
		...(trigger
			? { [LATE_ROOT_MODULE_ATTRIBUTE]: moduleUrl, [LATE_ROOT_TRIGGER_ATTRIBUTE]: JSON.stringify(trigger) }
			: { [ATTRIBUTES.moduleUrl]: moduleUrl }),
		[ATTRIBUTES.componentId]: componentId,
		[ATTRIBUTES.renderId]: renderId,
		[ATTRIBUTES.payload]: encodePayload(payload),
		...(router && { [ROUTER_ATTRIBUTE]: JSON.stringify(router) }),
		...host,
	})
		.map(([name, value]) => ` ${name}="${escapeAttribute(value)}"`)
		.join('');
	return { open: `<${ROOT_TAG} style="display:contents"${attributes}>`, close: `</${ROOT_TAG}>` };
}

export function readRootElement(host: Element): Root {
	const read = (field: keyof typeof ATTRIBUTES) => host.getAttribute(ATTRIBUTES[field]) ?? '';
	return {
		kind: read('kind') as Root['kind'],
		moduleUrl: read('moduleUrl'),
		componentId: read('componentId'),
		renderId: read('renderId'),
		payload: decodePayload(read('payload')),
	};
}
