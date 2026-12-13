import type { JsxRenderable } from '@ecopages/jsx';

export type DocsBodyProps = {
	/** Before the banner, such as the version banner of a snapshot. */
	notice?: JsxRenderable;
	banner?: JsxRenderable;
	children: JsxRenderable;
};

/**
 * The `<body>` both layouts render: the notice, the banner, the page, and the live region that announces a copy, from a fenced
 * block or a heading anchor.
 *
 * @remarks
 * What every docs page needs once in the browser is the site's Html: it runs `docsColorSchemeBootScript(docs)` before
 * first paint, and loads `@ecopages/docs-kit/client`, which starts the browser router, `registerCodeCopy()` and
 * `registerHeadingAnchors()`.
 */
export function DocsBody({ notice, banner, children }: DocsBodyProps): JsxRenderable {
	return (
		<body>
			{notice}
			{banner ? <div class="docs-banner">{banner}</div> : null}
			{children}
			<div class="docs-sr-only" role="status" aria-live="polite" data-copy-status></div>
		</body>
	);
}
