import { buildDefaultErrorHtml } from '../../../route-renderer/error-pages/default-error-pages.ts';
import {
	createDevRecoveryTag,
	DEV_RECOVERY_SCRIPT_URL,
	DEV_STALE_DOCUMENT_META,
} from '../../../hmr/dev-recovery-script.ts';
import { StaleDocumentError } from '../../../hmr/dev-client-runtime.ts';
import { formatErrorChain } from '../../../utils/format-error-chain.ts';
import { withUncachedDevHtml } from '../http/dev-html.ts';

/**
 * The `500` error document that answers an HTML request while the dev client runtimes cannot be built.
 *
 * @remarks
 * It is the framework document, not a custom 500 page, because a custom page would need the runtimes that failed to
 * load. It names the cause with its chain and is never cached, so the next request builds the runtimes again and,
 * once the cause is fixed, receives the page.
 */
export function createDevClientFailureResponse(error: unknown): Response {
	const details =
		error instanceof Error
			? { message: error.message, stack: formatErrorChain(error) }
			: { message: String(error) };
	return withUncachedDevHtml(
		new Response(buildDefaultErrorHtml(500, details), {
			status: 500,
			headers: { 'Content-Type': 'text/html; charset=utf-8' },
		}),
	);
}

/**
 * The `500` error document that refuses a response made while the vendor graph moved, and, for a request that can be
 * repeated, reloads the page once the graph has settled.
 *
 * @remarks
 * Like {@link createDevClientFailureResponse} it is the framework document and is never cached, and it loads no Browser
 * Runtime, since the runtimes it could name are the ones that moved. With `recover`, it carries the recovery script
 * and the {@link DEV_STALE_DOCUMENT_META} marker, which makes that script reload the page within its shared budget: a
 * request that crosses a rebuild is refused and the client recovers, and the server never renders again to reach
 * consistency. The script is inline, as in a dev document, unless the app configures a policy header, which could
 * refuse it.
 *
 * A request that is not safe to repeat gets no recovery: reloading the page the browser holds after a form `POST` can
 * send that request again, and the Endpoint already ran. The document asks the person to reload instead.
 */
export function createStaleDocumentResponse(
	error: Error,
	options: { recover: boolean; hasConfiguredPolicy: boolean },
): Response {
	const message = options.recover ? error.message : `${error.message} Reload the page to continue.`;
	const html = buildDefaultErrorHtml(500, { message, stack: formatErrorChain(error) });
	const tags = options.recover
		? `<meta name="${DEV_STALE_DOCUMENT_META}" content="">${createDevRecoveryTag(
				'',
				options.hasConfiguredPolicy ? DEV_RECOVERY_SCRIPT_URL : undefined,
			)}`
		: '';
	return withUncachedDevHtml(
		new Response(
			html.replace('<head>', () => `<head>${tags}`),
			{
				status: 500,
				headers: { 'Content-Type': 'text/html; charset=utf-8' },
			},
		),
	);
}

/**
 * Makes an HTML response an uncached dev document with `injectDevClientRuntimes`, or answers it with an error
 * document.
 *
 * @remarks
 * A response that crosses a rebuild of the vendor graph is refused, not made again: the request ran once, with its
 * middleware and its handler, and running it again to reach a consistent document could repeat their effects. A
 * {@link StaleDocumentError} is answered with the document that reloads the page once the graph has settled, or,
 * for a method that is not `GET` or `HEAD`, with one that asks for the reload, since reloading can send the request
 * again; a failed build of the dev client runtimes with the document that names its cause.
 */
export async function serveDevDocument(
	request: Request,
	response: Response,
	injectDevClientRuntimes: (response: Response) => Promise<Response>,
	hasConfiguredPolicy = false,
): Promise<Response> {
	try {
		return await injectDevClientRuntimes(withUncachedDevHtml(response));
	} catch (error) {
		return error instanceof StaleDocumentError
			? createStaleDocumentResponse(error, {
					recover: request.method === 'GET' || request.method === 'HEAD',
					hasConfiguredPolicy,
				})
			: createDevClientFailureResponse(error);
	}
}
