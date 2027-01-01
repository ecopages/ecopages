import {
	GLOBAL_INJECTOR_MAP_TYPE,
	PARTIAL_ASSETS_ATTRIBUTE,
	PARTIAL_DEPENDENCIES_ATTRIBUTE,
	PARTIAL_HYDRATION_ATTRIBUTE,
	PARTIAL_MAP_ATTRIBUTE,
	PARTIAL_MAP_EVENT,
	type PartialAssets,
	type PartialData,
} from '../types/partial.ts';
import { applyDocumentNonce, getDocumentNonce } from './document-nonce.ts';
import { deferAutomaticIslandMounts, mountIslandSubtrees, unmountIslands } from './island-lifecycle.ts';
import { ECO_HMR_HREF_ATTRIBUTE } from './navigation-attributes.ts';
import { isNonExecutableHeadScript } from './navigation-scripts/classification.ts';
import { loadDocumentScripts } from './navigation-scripts/global-scripts.ts';
import { readPolicyNonces } from '../utils/csp-nonce.ts';

export type ApplyPartialOptions = { swap?: 'inner' | 'outer' | 'append' | 'prepend' };

/** Why {@link applyPartial} rejects a response without a 2xx status, so the caller can decide what to show. */
export class PartialResponseError extends Error {
	override name = 'PartialResponseError';
	readonly status: number;
	/** The parsed body of an HTML response, such as an error fragment; `undefined` for any other content type. */
	readonly fragment: DocumentFragment | undefined;

	constructor(status: number, fragment: DocumentFragment | undefined) {
		super(`[ecopages] Partial request failed with status ${status}.`);
		this.status = status;
		this.fragment = fragment;
	}
}

const pendingStylesheets = new WeakMap<HTMLLinkElement, Promise<void>>();
const pendingSwaps = new WeakMap<Element, Promise<void>>();

function readAssets(value: unknown): PartialAssets {
	const isUrls = (urls: unknown): urls is string[] =>
		Array.isArray(urls) && urls.every((url) => typeof url === 'string');
	if (
		typeof value !== 'object' ||
		value === null ||
		!('styles' in value) ||
		!('scripts' in value) ||
		!isUrls(value.styles) ||
		!isUrls(value.scripts)
	) {
		throw new TypeError('[ecopages] A partial asset manifest needs arrays of style and script URLs.');
	}
	return { styles: value.styles, scripts: value.scripts };
}

function assetUrl(url: string, base: string): string {
	const resolved = new URL(url, base);
	if (!['http:', 'https:', 'data:', 'blob:'].includes(resolved.protocol)) {
		throw new TypeError(`[ecopages] Unsupported protocol for a partial asset: ${resolved.protocol}`);
	}
	return resolved.href;
}

function collectStyles(elements: Element[], urls: string[], base: string) {
	const styles = new Map<string, HTMLLinkElement>();
	const inlineStyles: HTMLStyleElement[] = [];
	for (const element of elements) {
		if (
			element instanceof HTMLLinkElement &&
			element.relList.contains('stylesheet') &&
			element.hasAttribute('href')
		) {
			element.href = assetUrl(element.getAttribute('href')!, base);
			styles.set(element.href, element);
		} else if (element instanceof HTMLStyleElement) inlineStyles.push(element);
	}
	for (const url of urls) {
		const href = assetUrl(url, base);
		if (styles.has(href)) continue;
		const link = document.createElement('link');
		link.rel = 'stylesheet';
		link.href = href;
		styles.set(href, link);
	}
	return { styles, inlineStyles };
}

function collectScripts(elements: Element[], urls: string[], base: string): HTMLScriptElement[] {
	const scripts = elements.filter((element) => element instanceof HTMLScriptElement);
	const loadedUrls = new Set<string>();
	for (const script of scripts) {
		const url = script.getAttribute('src');
		if (!url) continue;
		script.src = assetUrl(url, base);
		loadedUrls.add(script.src);
	}
	for (const url of urls) {
		const src = assetUrl(url, base);
		if (loadedUrls.has(src)) continue;
		const element = document.createElement('script');
		element.type = 'module';
		element.src = src;
		scripts.push(element);
		loadedUrls.add(src);
	}
	return scripts;
}

function readPartial(html: string, base: string, supplied?: PartialAssets) {
	const input = document.createElement('template');
	input.innerHTML = html;
	const template = input.content.firstElementChild;
	let assets = supplied ?? { styles: [], scripts: [] };
	let elements: Element[] = [];
	if (template instanceof HTMLTemplateElement) {
		const manifest = template.getAttribute(PARTIAL_ASSETS_ATTRIBUTE);
		if (manifest !== null) assets = readAssets(JSON.parse(manifest));
		if (manifest !== null || template.hasAttribute(PARTIAL_DEPENDENCIES_ATTRIBUTE)) {
			elements = [...template.content.children];
			template.remove();
		}
	}
	return {
		html: input.innerHTML,
		...collectStyles(elements, assets.styles, base),
		scripts: collectScripts(elements, assets.scripts, base),
	};
}

function partialPolicy(input: Response | PartialData | string) {
	const sourceNonces = input instanceof Response ? readPolicyNonces(input.headers) : [];
	const nonce = getDocumentNonce();
	const accepts = (script: HTMLScriptElement) => sourceNonces.length === 0 || sourceNonces.includes(script.nonce);
	const prepare = (script: HTMLScriptElement) => {
		if (nonce && accepts(script)) script.nonce = nonce;
	};
	return { accepts, prepare };
}

function parseFragment(html: string): DocumentFragment {
	const template = document.createElement('template');
	if (typeof template.setHTMLUnsafe === 'function') template.setHTMLUnsafe(html);
	else template.innerHTML = html;
	return template.content;
}

async function responseError(response: Response, type: string | undefined): Promise<PartialResponseError> {
	const fragment = type === 'text/html' ? parseFragment(await response.text()) : undefined;
	return new PartialResponseError(response.status, fragment);
}

async function unpack(input: Response | PartialData | string) {
	if (typeof input === 'string') return readPartial(input, document.baseURI);
	if (!(input instanceof Response)) return readPartial(input.html, document.baseURI, readAssets(input.assets));
	const type = input.headers.get('content-type')?.split(';', 1)[0]?.trim();
	if (!input.ok) throw await responseError(input, type);
	const base = input.url || document.baseURI;
	if (type === 'application/json' || type?.endsWith('+json')) {
		const data: unknown = await input.json();
		if (
			typeof data !== 'object' ||
			data === null ||
			!('html' in data) ||
			typeof data.html !== 'string' ||
			!('assets' in data)
		) {
			throw new TypeError('[ecopages] The partial response needs HTML and an asset manifest.');
		}
		return readPartial(data.html, base, readAssets(data.assets));
	}
	return readPartial(await input.text(), base);
}

/** Whether a live link holds the stylesheet at `href`, also after the HMR client gave it a cache-busting URL. */
function linksStylesheet(link: HTMLLinkElement, href: string): boolean {
	const serverHref = link.getAttribute(ECO_HMR_HREF_ATTRIBUTE);
	return link.href === href || (serverHref !== null && new URL(serverHref, link.baseURI).href === href);
}

function loadStylesheet(href: string, link: HTMLLinkElement): Promise<void> {
	const existing = [...document.head.querySelectorAll<HTMLLinkElement>('link[rel~="stylesheet"]')].find((element) =>
		linksStylesheet(element, href),
	);
	if (existing) return pendingStylesheets.get(existing) ?? Promise.resolve();

	const ready = new Promise<void>((resolve, reject) => {
		link.addEventListener('load', () => resolve(), { once: true });
		link.addEventListener(
			'error',
			() => {
				link.remove();
				reject(new Error(`[ecopages] Failed to load partial stylesheet: ${href}`));
			},
			{ once: true },
		);
	});
	pendingStylesheets.set(link, ready);
	applyDocumentNonce(link);
	document.head.append(link);
	return ready;
}

function installInlineStyles(styles: HTMLStyleElement[]): void {
	const present = new Set(
		[...document.head.querySelectorAll('style')].map((style) => `${style.media}\0${style.textContent}`),
	);
	for (const style of styles) {
		const key = `${style.media}\0${style.textContent}`;
		if (present.has(key)) continue;
		present.add(key);
		applyDocumentNonce(style);
		document.head.append(style);
	}
}

/** Keeps the fragment's lazy-trigger map in the head and has the injector read it. */
function installTriggerMaps(scripts: HTMLScriptElement[]): void {
	const installed = [...document.querySelectorAll(`script[type="${GLOBAL_INJECTOR_MAP_TYPE}"]`)];
	for (const map of scripts) {
		if (map.type !== GLOBAL_INJECTOR_MAP_TYPE) continue;
		if (installed.some((other) => other.textContent === map.textContent)) continue;
		map.setAttribute(PARTIAL_MAP_ATTRIBUTE, '');
		document.head.append(map);
		document.dispatchEvent(new Event(PARTIAL_MAP_EVENT));
	}
}

/** Activates the inline classic scripts that supplied state to the server-rendered roots. */
function activateInlineScripts(roots: Element[], policy: ReturnType<typeof partialPolicy>): void {
	for (const root of roots) {
		const selector = `script[${PARTIAL_HYDRATION_ATTRIBUTE}]`;
		const scripts = root.matches(selector) ? [root] : root.querySelectorAll(selector);
		for (const script of scripts) {
			if (
				!(script instanceof HTMLScriptElement) ||
				script.hasAttribute('src') ||
				isNonExecutableHeadScript(script) ||
				script.type === 'module' ||
				!policy.accepts(script)
			)
				continue;
			const active = document.createElement('script');
			for (const { name, value } of script.attributes) active.setAttribute(name, value);
			active.textContent = script.textContent;
			policy.prepare(active);
			script.replaceWith(active);
		}
	}
}

async function apply(
	target: Element,
	input: Response | PartialData | string,
	swap: NonNullable<ApplyPartialOptions['swap']>,
) {
	if (!target.isConnected) throw new Error('[ecopages] The partial swap target is detached.');
	const { html, styles, inlineStyles, scripts } = await unpack(input);
	const policy = partialPolicy(input);
	const permittedScripts = scripts.filter((script) => script.hasAttribute('src') || policy.accepts(script));
	await Promise.all([...styles].map(([href, link]) => loadStylesheet(href, link)));
	installInlineStyles(inlineStyles);
	if (!(await loadDocumentScripts(permittedScripts, policy.prepare)))
		throw new Error('[ecopages] Failed to load a partial script.');
	if (!target.isConnected) throw new Error('[ecopages] The partial swap target left the document.');
	installTriggerMaps(permittedScripts);

	const fragment = parseFragment(html);
	const roots = [...fragment.children];
	const resume = deferAutomaticIslandMounts();
	try {
		switch (swap) {
			case 'inner':
				for (const child of [...target.children]) unmountIslands(child);
				target.replaceChildren(fragment);
				break;
			case 'outer':
				unmountIslands(target);
				target.replaceWith(fragment);
				break;
			case 'append':
				target.append(fragment);
				break;
			case 'prepend':
				target.prepend(fragment);
				break;
		}
		activateInlineScripts(roots, policy);
	} finally {
		resume();
	}
	await mountIslandSubtrees(roots);
}

/**
 * Loads the asset Dependencies of a trusted partial before inserting it and mounting its Island Hosts.
 *
 * @remarks
 * Accepts the HTML or JSON response of an Ecopages Endpoint, its body as a string, or the `PartialData` returned by
 * `ctx.renderPartialData()`. The default swap replaces the target's children. A `Response` without a 2xx status rejects
 * with a {@link PartialResponseError} and leaves the target as it was.
 */
export function applyPartial(
	target: Element,
	input: Response | PartialData | string,
	{ swap = 'inner' }: ApplyPartialOptions = {},
): Promise<void> {
	const previous = pendingSwaps.get(target);
	const running = previous
		? previous.catch(() => {}).then(() => apply(target, input, swap))
		: apply(target, input, swap);
	const settle = () => {
		if (pendingSwaps.get(target) === running) pendingSwaps.delete(target);
	};
	pendingSwaps.set(target, running);
	void running.then(settle, settle);
	return running;
}
