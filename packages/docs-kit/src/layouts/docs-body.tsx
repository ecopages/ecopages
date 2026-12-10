import type { JsxRenderable } from '@ecopages/jsx';

export type DocsBodyProps = {
	banner?: JsxRenderable;
	children: JsxRenderable;
};

/**
 * The `<body>` both layouts render: the banner, the page, and the live region that announces a fenced block's copy.
 *
 * @remarks
 * What every docs page needs once in the browser is the site's: its Html shell runs `DOCS_COLOR_SCHEME_BOOT_SCRIPT`
 * before first paint, and its Browser Script starts the browser router and `registerCodeCopy()`.
 */
export function DocsBody({ banner, children }: DocsBodyProps): JsxRenderable {
	return (
		<body>
			{banner ? <div class="docs-banner">{banner}</div> : null}
			{children}
			<div class="docs-sr-only" role="status" aria-live="polite" data-code-copy-status></div>
		</body>
	);
}
