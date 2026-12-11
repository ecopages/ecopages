import { copyTextToClipboard, showCopyFeedback } from './copy-feedback.ts';

const codeCopySelector = '[data-rehype-pretty-copy]';

function onCodeCopyClick(event: MouseEvent): void {
	const target = event.target instanceof Element ? event.target.closest(codeCopySelector) : null;
	if (!(target instanceof HTMLButtonElement)) return;

	const source = target.dataset.rehypePrettyCopy;
	if (!source) return;

	void copyTextToClipboard(source, target)
		.then(() => showCopyFeedback(target, false, 'Code copied to clipboard'))
		.catch(() => showCopyFeedback(target, true, 'Could not copy code'));
}

/**
 * Handles clicks on fenced code copy buttons for the whole document.
 *
 * @returns A function that removes the listener.
 */
export function registerCodeCopy(): () => void {
	document.addEventListener('click', onCodeCopyClick);
	return () => document.removeEventListener('click', onCodeCopyClick);
}
