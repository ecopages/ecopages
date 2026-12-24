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

const ATTRIBUTES = {
	kind: 'data-eco-root-kind',
	moduleUrl: 'data-eco-root-module',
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

/** The markup before and after the server HTML of `root`. */
export function renderRootElement(root: Root): { open: string; close: string } {
	const values: Record<keyof typeof ATTRIBUTES, string> = { ...root, payload: encodePayload(root.payload) };
	const attributes = Object.entries(ATTRIBUTES)
		.map(([field, name]) => ` ${name}="${escapeAttribute(values[field as keyof typeof ATTRIBUTES])}"`)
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
