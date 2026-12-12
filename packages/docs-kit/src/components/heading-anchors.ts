import { copyTextToClipboard, showCopyFeedback } from './copy-feedback.ts';

/** The class `rehypeHeadingAnchors` gives each heading's link, which `heading-anchor.css` styles. */
export const HEADING_ANCHOR_CLASS = 'docs-heading-anchor';

/**
 * @remarks
 * A click with a modifier key or another button keeps the browser's behaviour, such as opening the link in a new tab.
 * The URL is built from `location`, which already carries the app's Base Path.
 */
function onHeadingAnchorClick(event: MouseEvent): void {
	if (event.defaultPrevented || event.button !== 0) return;
	if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
	const anchor = event.target instanceof Element ? event.target.closest(`a.${HEADING_ANCHOR_CLASS}`) : null;
	if (!(anchor instanceof HTMLAnchorElement)) return;
	const { hash } = new URL(anchor.href);
	const heading = document.getElementById(decodeURIComponent(hash.slice(1)));
	if (!heading) return;

	event.preventDefault();
	const url = `${window.location.origin}${window.location.pathname}${window.location.search}${hash}`;
	window.history.replaceState(window.history.state, '', url);
	const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
	heading.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth', block: 'start' });

	void copyTextToClipboard(url, anchor)
		.then(() => showCopyFeedback(anchor, false, 'Link copied to clipboard'))
		.catch(() => showCopyFeedback(anchor, true, 'Could not copy link'));
}

/**
 * Makes each heading anchor copy its heading's URL: a click copies it, puts its hash in the address bar and scrolls
 * to the heading.
 *
 * @remarks
 * One listener on `document` serves every page, so it keeps working after a browser-router navigation swaps the
 * page. The hash is set with `history.replaceState`, as the table of contents does, so a click adds no history entry
 * for the back button to step through. Without this script the anchor is a plain fragment link.
 *
 * @returns A function that removes the listener.
 */
export function registerHeadingAnchors(): () => void {
	document.addEventListener('click', onHeadingAnchorClick);
	return () => document.removeEventListener('click', onHeadingAnchorClick);
}
