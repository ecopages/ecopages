import { createComponent, NoHydration, resolveSSRNode, ssr, ssrHydrationKey } from '@solidjs/web';
import { createRoot, NotReadyError } from 'solid-js';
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

/**
 * Puts HTML another Integration rendered in a Solid tree.
 *
 * @remarks
 * Where the tree hydrates, the HTML goes in an element with the hydration key the browser claims it by. Where it does
 * not, there is no key and the HTML stands alone.
 *
 * @param waitFor - Throws Solid's `NotReadyError` while the subtree has to wait, so Solid waits as for its own content.
 */
export function foreignSubtree(html: string, waitFor?: () => void): unknown {
	const key = ssrHydrationKey();
	const subtree = markup(
		key ? `<${FOREIGN_SUBTREE_TAG}${key} style="display:contents">${html}</${FOREIGN_SUBTREE_TAG}>` : html,
	);
	if (!waitFor) return subtree;
	return () => {
		waitFor();
		return subtree;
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
 * @returns Reads the HTML. It throws `NotReadyError` while the children wait for async content.
 */
export function renderChildren(readChildren: () => unknown): () => string {
	let node = createRoot(
		() =>
			resolveMarkup(
				createComponent(NoHydration, {
					get children() {
						return readChildren() as never;
					},
				}),
			),
		{ id: '' },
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
