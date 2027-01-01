import { formatErrorChain } from '../utils/format-error-chain.ts';
import { escapeHtml } from '../utils/html-escaping.ts';
import { isDevelopmentRuntime } from '../utils/runtime.ts';
import type { PartialRenderError } from './page-render-error.ts';

/**
 * The markup that answers a failed partial: no document, so it can stand where the partial would have.
 *
 * @remarks
 * What the view threw, with its `cause` chain, is included in development only.
 */
export function renderPartialErrorFragment(error: PartialRenderError): string {
	const details = isDevelopmentRuntime() ? `<pre>${escapeHtml(formatErrorChain(error.cause ?? error))}</pre>` : '';
	return `<div class="eco-partial-error" role="alert"><p>Something went wrong</p>${details}</div>`;
}
