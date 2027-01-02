import type { InlineStylesheetsMode } from '../../../../types/asset-types.ts';
import { isExternalReference, listCssReferences } from './css-scanner.ts';

/** The size a stylesheet stays under for `inlineStylesheets: 'auto'` to inline it, as Astro does. */
export const AUTO_INLINE_STYLESHEET_BYTES = 4096;

/** What `<style>` can carry over from the attributes of a stylesheet `<link>`, besides `data-*`. */
const STYLE_ELEMENT_ATTRIBUTES = new Set(['id', 'media', 'nonce', 'title']);

/**
 * Whether `inlineStylesheets` picks a linked stylesheet of `css` to be inlined.
 *
 * @remarks
 * A declaration that sets `inline` keeps its choice, and one with an attribute only a `<link>` has, such as
 * `integrity` or `rel="preload"`, stays linked.
 */
export function selectsInlining(
	mode: InlineStylesheetsMode,
	dep: { inline?: boolean; attributes?: Record<string, string> },
	css: string,
): boolean {
	if (mode === 'never' || dep.inline !== undefined) return false;
	const carriesOver = Object.entries(dep.attributes ?? {}).every(([name, value]) =>
		name === 'rel' ? value === 'stylesheet' : name.startsWith('data-') || STYLE_ELEMENT_ATTRIBUTES.has(name),
	);
	return carriesOver && (mode === 'always' || Buffer.byteLength(css) < AUTO_INLINE_STYLESHEET_BYTES);
}

/**
 * Whether `css` means the same in a `<style>` element as in the file it was written to.
 *
 * @remarks
 * A relative `url()` or `@import` left as written resolves against the Page there, and `</style` would close the
 * element.
 */
export function keepsMeaningInStyleElement(css: string): boolean {
	const { references, imports } = listCssReferences(css);
	return (
		!/<\/style/i.test(css) &&
		[...references, ...imports.map(({ specifier }) => specifier)].every(isExternalReference)
	);
}
