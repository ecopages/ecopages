import type { ContentWrapper } from '@ecopages/core/integration';
import { createComponent, escape, NoHydration, resolveSSRNode, ssr, ssrHydrationKey } from '@solidjs/web';
import { createRoot, createUniqueId, NotReadyError } from 'solid-js';
import { markChildren } from './foreign-children.ts';
import { FOREIGN_SUBTREE_TAG } from './foreign-subtree-tag.ts';
import { UnsupportedSolidError } from './unsupported-solid-error.ts';

type SsrArguments = Parameters<typeof ssr>;

/**
 * What Solid's server markup resolves to: text parts, and between them a hole for each part that waits for one of the
 * promises.
 */
type ResolvedMarkup = { t: string[]; h: unknown[]; p: PromiseLike<unknown>[] };

/** The place a `<Loading>` that waits leaves in the markup. */
const PENDING_LOADING = '<template id="pl-';

function resolveMarkup(node: unknown): ResolvedMarkup {
	const resolved = resolveSSRNode(node as Parameters<typeof resolveSSRNode>[0]) as unknown as
		Partial<ResolvedMarkup> | undefined;
	if (!Array.isArray(resolved?.t) || !Array.isArray(resolved.h) || !Array.isArray(resolved.p)) {
		throw new UnsupportedSolidError('resolved children to a form @ecopages/solid cannot read');
	}
	return resolved as ResolvedMarkup;
}

/** Puts HTML in a Solid tree as it is, where Solid would escape a string. */
export function markup(html: string): unknown {
	return ssr(html as unknown as SsrArguments[0]);
}

/** Puts an element the browser never gets around content, so it takes no hydration key from the tree. */
export function wrapContent(content: unknown, { tag, attributes }: ContentWrapper): unknown {
	const written = Object.entries(attributes).map(([name, value]) => ` ${name}="${value}"`);
	return ssr(
		[`<${tag}${written.join('')}>`, `</${tag}>`] as unknown as SsrArguments[0],
		escape(content as Parameters<typeof escape>[0]) as SsrArguments[1],
	);
}

/** The hydration key of the next element in a Solid tree, or an empty text where the tree does not hydrate. */
function nextHydrationKey(): string {
	return ssrHydrationKey().replace(' _hk=', '');
}

function wrapSubtree(html: string, key: string): unknown {
	return markup(
		key ? `<${FOREIGN_SUBTREE_TAG} _hk=${key} style="display:contents">${html}</${FOREIGN_SUBTREE_TAG}>` : html,
	);
}

/**
 * Puts HTML another Integration rendered in a Solid tree.
 *
 * @remarks
 * Where the tree hydrates, the HTML goes in an element with the hydration key the browser claims it by. Where it does
 * not, there is no key and the HTML stands alone.
 */
export function foreignSubtree(html: string): unknown {
	return wrapSubtree(html, nextHydrationKey());
}

/** A subtree around a Component of another Integration that gets children from Solid. */
export type ForeignSubtreeWithChildren = {
	/**
	 * Reads the HTML of the children, in the marks the browser finds them by.
	 *
	 * @throws `NotReadyError` while they wait for async content.
	 */
	readChildren: () => string;
	/** Puts the HTML of the Component in the tree. Solid waits for the children as for its own content. */
	wrap: (html: string) => unknown;
};

/** Opens a {@link foreignSubtree} for a Component whose children render as part of the running render. */
export function openForeignSubtree(children: () => unknown): ForeignSubtreeWithChildren {
	const key = nextHydrationKey();
	const readHtml = renderChildren(children, key || createUniqueId());
	return {
		readChildren: () => markChildren(readHtml(), key),
		wrap: (html) => {
			const subtree = wrapSubtree(html, key);
			return () => {
				readHtml();
				return subtree;
			};
		},
	};
}

/**
 * Renders children for another Integration, as part of the render that is running, so they read its context.
 *
 * @remarks
 * The browser never renders them, so they get an owner of their own and take no hydration key from the tree. A
 * `<Loading>` in them cannot wait: Solid would put its content in place in its own output, which these children are
 * not part of.
 *
 * @param place - Unique in the document. The ids in the children start with it. The hydration key of the subtree
 * serves where there is one, so the tree takes no id the browser would not. A tree without hydration keys is never
 * rendered in the browser, so there it can be any id of the tree.
 *
 * @returns Reads the HTML. It throws `NotReadyError` while the children wait for async content.
 */
function renderChildren(readChildren: () => unknown, place: string): () => string {
	let node = createRoot(
		() =>
			resolveMarkup(
				createComponent(NoHydration, {
					get children() {
						return readChildren() as never;
					},
				}),
			),
		{ id: `${place}-` },
	);
	let html: string | undefined;
	return () => {
		if (html !== undefined) return html;
		if (node.h.length > 0) node = resolveMarkup(ssr(node.t as SsrArguments[0], ...(node.h as SsrArguments[1][])));
		if (node.h.length > 0) throw new NotReadyError(Promise.allSettled(node.p));
		const text = node.t.join('');
		if (text.includes(PENDING_LOADING)) {
			throw new Error(
				'[ecopages] A <Loading> in the children of a Component another Integration renders has to wait. Put the <Loading> around that Component instead.',
			);
		}
		html = text;
		return html;
	};
}
