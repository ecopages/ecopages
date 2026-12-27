import { TRIGGER_ROOT_TAG } from '@ecopages/core/internal/server';
import { ReactRenderError } from './errors.ts';

const TRIGGER_ROOT = `<${TRIGGER_ROOT_TAG}[^>]* data-eco-file="([^"]*)">`;

/** A Suspense boundary, which React marks with a comment, before any element of a Component with a lazy script. */
const SUSPENSE_IN_TRIGGER_ROOT = new RegExp(`${TRIGGER_ROOT}(?:<${TRIGGER_ROOT_TAG}[^>]*>|[^<])*<!--\\$`);

/** The `<html>` of a document inside the element around a Component with a lazy script. */
const DOCUMENT_IN_TRIGGER_ROOT = new RegExp(`${TRIGGER_ROOT}(?:<${TRIGGER_ROOT_TAG}[^>]*>)*<html[\\s>]`);

function findFile(pattern: RegExp, html: string): string | undefined {
	const file = pattern.exec(html)?.[1];
	return file && decodeURIComponent(file);
}

/**
 * Fails a Component of a streamed Page whose lazy trigger would sit on a `<Suspense>`.
 *
 * @remarks
 * Its content may come after the shell, which then has no element for the trigger. Development sends the finished
 * document and a fast render may too, so the check does not depend on what was ready.
 */
export function assertNoSuspenseRoot(html: string): void {
	const file = findFile(SUSPENSE_IN_TRIGGER_ROOT, html);
	if (file === undefined) return;
	throw new ReactRenderError(
		`${file} declares a lazy script and has <Suspense> as its root, on a Page with "stream: true". Its content can arrive late, and the trigger of the script needs an element. Put an element around the <Suspense>.`,
	);
}

/**
 * Fails an Html template with a lazy script that renders `<html>` through another component.
 *
 * @remarks
 * The element around that component is then the root of the tree, so React writes no document and puts `<title>` and
 * other head tags in front of `<html>`.
 */
export function assertDocumentIsRoot(html: string): void {
	const file = findFile(DOCUMENT_IN_TRIGGER_ROOT, html);
	if (file === undefined) return;
	throw new ReactRenderError(
		`${file} declares a lazy script and renders <html> through another component, so React cannot write the document. Return the <html> element from the Html template itself.`,
	);
}
