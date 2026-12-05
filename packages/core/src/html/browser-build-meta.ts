import { BROWSER_BUILD_META } from '../client/navigation-attributes.ts';
import { escapeHtmlAttribute } from '../utils/html-escaping.ts';
import { findElements, getAttribute, parseHtml } from './html-source-parser.ts';

/**
 * @remarks
 * Runs after the Integration has finalized the document so the build identity takes precedence over
 * any copies in Page or Html markup. The meta opens an implicit head when the Html omits the head tags.
 */
export function stampBrowserBuildMeta(html: string, browserBuildId: string): string {
	const nodes = parseHtml(html);
	const [head] = findElements(nodes, (element) => element.tagName === 'head');
	const [root] = findElements(nodes, (element) => element.tagName === 'html');
	const doctype = nodes.find((node) => node.type === 'doctype');
	const insertAt = head?.contentEnd ?? root?.startTagEnd ?? doctype?.end ?? 0;
	const meta = `<meta name="${BROWSER_BUILD_META}" content="${escapeHtmlAttribute(browserBuildId)}">`;
	const existing = findElements(
		nodes,
		(element) =>
			element.tagName === 'meta' && getAttribute(element, 'name')?.value.toLowerCase() === BROWSER_BUILD_META,
	);
	const edits = existing.map(({ start, end }) => ({ start, end, replacement: '' }));
	edits.push({ start: insertAt, end: insertAt, replacement: meta });
	return edits
		.sort((left, right) => right.start - left.start || right.end - left.end)
		.reduce(
			(output, { start, end, replacement }) => `${output.slice(0, start)}${replacement}${output.slice(end)}`,
			html,
		);
}

/** `html` without any `eco-browser-build` meta, as a document holds before a build identity is named in it. */
export function removeBrowserBuildMeta(html: string): string {
	const existing = findElements(
		parseHtml(html),
		(element) =>
			element.tagName === 'meta' && getAttribute(element, 'name')?.value.toLowerCase() === BROWSER_BUILD_META,
	);
	return existing
		.toSorted((left, right) => right.start - left.start)
		.reduce((output, { start, end }) => `${output.slice(0, start)}${output.slice(end)}`, html);
}
