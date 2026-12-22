/** The script that names the React id prefix of a streamed Page, for the browser to hydrate it with the same ids. */
export const PAGE_ROOT_SCRIPT_ID = '__ECO_REACT_ROOT__';

/** Emits the id prefix of a streamed Page as JSON, which a CSP does not block. */
export function serializePageRootId(identifierPrefix: string): string {
	return `<script id="${PAGE_ROOT_SCRIPT_ID}" type="application/json">${JSON.stringify(identifierPrefix)}</script>`;
}

/**
 * Takes the id prefix the Page was rendered with out of the document, or returns `undefined` for a Page that was not
 * streamed.
 *
 * @remarks
 * A client navigation keeps the body, so the script would otherwise give its prefix to the next Page mounted there.
 */
export function takePageRootId(source: Pick<Document, 'getElementById'> = document): string | undefined {
	const script = source.getElementById(PAGE_ROOT_SCRIPT_ID);
	script?.remove();
	return script?.textContent ? String(JSON.parse(script.textContent)) : undefined;
}
