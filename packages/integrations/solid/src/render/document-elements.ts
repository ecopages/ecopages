import type { LateFrame } from '@ecopages/core/integration';

const ATTRIBUTES = /[^>"']*(?:(?:"[^"]*"|'[^']*')[^>"']*)*/.source;

/** A comment, an element whose content is text, or a start tag, whose name is the second group. */
const TOKEN = new RegExp(
	`<!--[\\s\\S]*?-->|<(iframe|noscript|script|style|textarea|title)\\b${ATTRIBUTES}>[\\s\\S]*?</\\1\\s*>|<([a-z][^\\s/>]*)${ATTRIBUTES}>`,
	'gi',
);

const DOCUMENT_ELEMENTS = new Set(['html', 'head', 'body']);

/** The first element in `html` that a document has only once: `html`, `head` or `body`. */
export function findDocumentElement(html: string): string | undefined {
	if (!/<(?:html|head|body)[\s/>]/i.test(html)) return undefined;
	for (const [, , tag] of html.matchAll(TOKEN)) {
		const name = tag?.toLowerCase();
		if (name && DOCUMENT_ELEMENTS.has(name)) return name;
	}
	return undefined;
}

function describeMisplacedElement(html: string, files: readonly string[]): Error | undefined {
	const element = findDocumentElement(html);
	if (!element) return undefined;
	return new Error(
		`[ecopages] A Solid Page, or one of its Layouts, renders <${element}>${files.length > 0 ? ` (${files.join(', ')})` : ''}. The Page hydrates inside <body>, where the browser drops that tag. Render <${element}> in the Html template (src/includes/html.*), and a fragment or another element here.`,
	);
}

/**
 * Fails a Page whose tree renders an element of the document.
 *
 * @remarks
 * The Page is inside `<body>`, where the browser drops the tag. Solid then looks for an element that is not there, and
 * nothing on the Page responds.
 */
export function assertLeavesDocumentToHtml(html: string, files: readonly string[]): void {
	const error = describeMisplacedElement(html, files);
	if (error) throw error;
}

/**
 * Reports and drops the late content of a Page that renders an element of the document, as
 * {@link assertLeavesDocumentToHtml} fails its shell: the status is already sent.
 */
export async function* dropDocumentElements(
	frames: AsyncIterable<LateFrame>,
	files: readonly string[],
	onError: (error: Error) => void,
): AsyncGenerator<LateFrame> {
	for await (const frame of frames) {
		const error = describeMisplacedElement(frame.html, files);
		if (!error) {
			yield frame;
			continue;
		}
		onError(error);
		frame.onDropped?.();
	}
}

/**
 * Fails a document whose Html template renders no `<head>`.
 *
 * @remarks
 * Core writes the bootstrap script there, so the Page would show and never respond.
 */
export function assertDocumentHead(html: string): string {
	if (/<head[\s>]/i.test(html)) return html;
	throw new Error(
		'[ecopages] The Html template renders no <head>, so the Solid Page inside it cannot hydrate: Ecopages writes its scripts there. Render <head> in the Html template (src/includes/html.*).',
	);
}
