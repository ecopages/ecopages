import { isWithinBasePath } from '../../utils/base-path.ts';
import { normalizePathname } from '../../utils/path-pattern.ts';
import { isStaticAssetHref } from './link-intent.ts';

/**
 * Canonical link interception, prefetch eligibility, and HTML fetch guards.
 * @module
 */
export type LinkNavigationPolicyOptions = {
	/** Attribute that forces a full document reload instead of SPA navigation. */
	reloadAttribute?: string;
	/** Attribute that opts a link out of prefetch. */
	noPrefetchAttribute?: string;
};

export type LinkNavigationDecision =
	| { shouldIntercept: true; href: string }
	| {
			shouldIntercept: false;
			reason:
				| 'modified-click'
				| 'non-left-click'
				| 'external-target'
				| 'explicit-reload'
				| 'download'
				| 'no-prefetch'
				| 'invalid-href'
				| 'cross-origin'
				| 'outside-base-path'
				| 'static-asset'
				| 'same-page-hash';
	  };

type LinkIneligibilityReason = Exclude<LinkNavigationDecision, { shouldIntercept: true }>['reason'];

/**
 * Shared anchor/href checks for navigation interception and prefetch eligibility.
 */
function getLinkIneligibilityReason(
	link: HTMLAnchorElement,
	options: LinkNavigationPolicyOptions,
): LinkIneligibilityReason | null {
	if (options.noPrefetchAttribute && link.hasAttribute(options.noPrefetchAttribute)) {
		return 'no-prefetch';
	}
	if (options.reloadAttribute && link.hasAttribute(options.reloadAttribute)) {
		return 'explicit-reload';
	}
	if (link.hasAttribute('download')) {
		return 'download';
	}

	const href = link.getAttribute('href');
	if (!href || href.startsWith('javascript:')) {
		return 'invalid-href';
	}
	if (href.startsWith('#')) {
		return isSamePageHref(link.href) ? 'same-page-hash' : 'invalid-href';
	}

	const url = new URL(link.href);
	if (url.origin !== window.location.origin) {
		return 'cross-origin';
	}
	if (!isWithinBasePath(url.pathname)) {
		return 'outside-base-path';
	}
	if (isStaticAssetHref(link.href)) {
		return 'static-asset';
	}

	return null;
}

/**
 * Returns the same-origin path, query, and hash an anchor navigates to.
 *
 * @remarks
 * Resolves through the anchor's own `href` property, so relative links (`?page=2`,
 * `next`, `../x`) and `<base href>` resolve exactly as a full page load would instead
 * of against the origin. Call only after the link passed the same-origin checks.
 */
function getLinkNavigationHref(link: HTMLAnchorElement): string {
	const url = new URL(link.href);
	return `${url.pathname}${url.search}${url.hash}`;
}

/**
 * Returns whether an href targets the current origin, pathname, and query.
 *
 * @remarks
 * Fragments are ignored because they scroll within the current page and do not
 * require fetching another document. Trailing slashes are ignored too: `/x` and `/x/` are two spellings of one Page,
 * one of which the server redirects to the other.
 */
export function isSamePageHref(href: string, currentHref: string = window.location.href): boolean {
	if (!href) {
		return false;
	}

	const currentUrl = new URL(currentHref, globalThis.window?.location?.href ?? 'http://localhost/');
	const targetUrl = new URL(href, currentUrl);

	return (
		targetUrl.origin === currentUrl.origin &&
		normalizePathname(targetUrl.pathname) === normalizePathname(currentUrl.pathname) &&
		targetUrl.search === currentUrl.search
	);
}

/** Returns whether an href adds a fragment to the current page. */
export function isSamePageHashNavigationHref(href: string): boolean {
	return new URL(href, window.location.href).hash.length > 0 && isSamePageHref(href);
}

/** A click on a link to a fragment of the current page, which the browser is about to follow. */
export type EcoFragmentClick = {
	href: string;
	event: MouseEvent;
	timestamp: number;
};

/** Returns the click to remember for {@link isFragmentPopState}, or `null` when it follows no fragment of the page. */
export function getFragmentClick(
	event: MouseEvent,
	link: HTMLAnchorElement,
	decision: LinkNavigationDecision,
	timestamp: number,
): EcoFragmentClick | null {
	if (decision.shouldIntercept || decision.reason !== 'same-page-hash') return null;
	return { href: link.href, event, timestamp };
}

/**
 * Returns whether a `popstate` only moved within the shown page, so a router leaves it to the browser.
 *
 * @param href - The absolute URL the browser is at now
 * @param shownHref - The absolute URL the shown page was committed at, or the last fragment followed in it
 * @param click - The last click, when it was on a fragment link and no `popstate` came since
 * @param now - The current time, on the clock of `click.timestamp`
 *
 * @remarks
 * The browser fires `popstate` for a followed fragment link too, and has moved scroll and focus by then. A router that
 * answered by loading the page again would replace the focused element.
 *
 * Without a click, only a different fragment counts. Two equal URLs do not: a script may have pushed an entry of its
 * own and changed the page, and going back from it has to load the page again. The click tells a fragment followed
 * twice from that case, and also one followed after a script changed the URL.
 *
 * A click counts only for the `popstate` it causes. One that a script cancelled causes none, and `defaultPrevented`
 * tells so once every listener ran. The age limit covers any other click without a `popstate`.
 */
export function isFragmentPopState(
	href: string,
	shownHref: string,
	click: EcoFragmentClick | null,
	now: number,
	maxAgeMs = 1000,
): boolean {
	if (click && click.href === href && !click.event.defaultPrevented && now - click.timestamp <= maxAgeMs) {
		return true;
	}
	return href !== shownHref && (href.includes('#') || shownHref.includes('#')) && isSamePageHref(href, shownHref);
}

/**
 * Decides whether a pointer or click on an anchor should be handled as SPA navigation.
 *
 * @remarks
 * An intercepted decision carries the resolved same-origin path, query, and hash, never the raw attribute.
 */
export function getLinkNavigationDecision(
	event: MouseEvent | PointerEvent,
	link: HTMLAnchorElement,
	options: LinkNavigationPolicyOptions,
): LinkNavigationDecision {
	if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
		return { shouldIntercept: false, reason: 'modified-click' };
	}
	if (event.button !== 0) {
		return { shouldIntercept: false, reason: 'non-left-click' };
	}

	const target = link.getAttribute('target');
	if (target && target !== '_self') {
		return { shouldIntercept: false, reason: 'external-target' };
	}

	const ineligibility = getLinkIneligibilityReason(link, options);
	if (ineligibility) {
		return { shouldIntercept: false, reason: ineligibility };
	}

	const href = getLinkNavigationHref(link);
	if (isSamePageHashNavigationHref(href)) {
		return { shouldIntercept: false, reason: 'same-page-hash' };
	}

	return { shouldIntercept: true, href };
}

/**
 * Returns the resolved same-origin href when SPA navigation should intercept the click, otherwise `null`.
 */
export function getNavigableHrefFromClick(
	event: MouseEvent | PointerEvent,
	link: HTMLAnchorElement,
	options: LinkNavigationPolicyOptions,
): string | null {
	const decision = getLinkNavigationDecision(event, link, options);
	return decision.shouldIntercept ? decision.href : null;
}

export type FormNavigationDecision =
	| { shouldIntercept: true; href: string }
	| {
			shouldIntercept: false;
			reason:
				| 'not-a-form'
				| 'default-prevented'
				| 'non-get-method'
				| 'external-target'
				| 'explicit-reload'
				| 'cross-origin'
				| 'outside-base-path'
				| 'static-asset'
				| 'ambiguous-path';
	  };

/**
 * Decides whether a form submission should be handled as SPA navigation.
 *
 * @remarks
 * Only a GET submission to a same-origin page is a navigation: the browser would load the action URL with the
 * fields as its query, and the decision carries that same-origin path, query and hash. The method, action and
 * target come from the submitter first (`formmethod`, `formaction`, `formtarget`), then the form, and the
 * attributes are read by name, since a control named `action` or `method` shadows the form's own property. A
 * method that is not `post` or `dialog` is GET, as in a browser. The fields are serialized as a browser does,
 * a file as its name and a line break as CRLF, and the action's own query is replaced. The submitter's entry
 * comes from `new FormData(form, submitter)`, which Chrome 112, Safari 16.4 and Firefox 111 first support; an
 * older browser leaves it out. A submission a listener already cancelled is declined as `default-prevented`.
 */
export function getFormNavigationDecision(
	event: SubmitEvent,
	options: LinkNavigationPolicyOptions,
): FormNavigationDecision {
	const form = event.target;
	if (!(form instanceof HTMLFormElement)) {
		return { shouldIntercept: false, reason: 'not-a-form' };
	}
	if (event.defaultPrevented) {
		return { shouldIntercept: false, reason: 'default-prevented' };
	}

	const submitter = event.submitter;
	const ownership = getFormOwnershipReason(form, submitter, options);
	if (ownership) {
		return { shouldIntercept: false, reason: ownership };
	}

	const action = readSubmissionAttribute(form, submitter, 'formaction', 'action');
	const url = new URL(action || window.location.href, document.baseURI);
	if (url.origin !== window.location.origin) {
		return { shouldIntercept: false, reason: 'cross-origin' };
	}
	if (!isWithinBasePath(url.pathname)) {
		return { shouldIntercept: false, reason: 'outside-base-path' };
	}
	if (isStaticAssetHref(url.href)) {
		return { shouldIntercept: false, reason: 'static-asset' };
	}
	if (url.pathname.startsWith('//')) {
		return { shouldIntercept: false, reason: 'ambiguous-path' };
	}

	const params = new URLSearchParams();
	for (const [name, value] of new FormData(form, submitter)) {
		params.append(toCrlf(name), toCrlf(typeof value === 'string' ? value : value.name));
	}
	url.search = params.toString();

	return { shouldIntercept: true, href: `${url.pathname}${url.search}${url.hash}` };
}

/**
 * Reads a submission attribute from the submitter when it has the attribute, even empty, and from the form otherwise.
 *
 * @remarks
 * An empty `formaction` is the document URL and an empty `formtarget` is the current browsing context, so neither
 * falls back to the form's value the way a missing attribute does. `null` means neither element has it.
 */
function readSubmissionAttribute(
	form: HTMLFormElement,
	submitter: HTMLElement | null,
	submitterName: 'formaction' | 'formmethod' | 'formtarget',
	formName: 'action' | 'method' | 'target',
): string | null {
	const owner = submitter?.hasAttribute(submitterName) ? submitter : form;
	return owner.getAttribute(owner === form ? formName : submitterName);
}

/** Writes line breaks as the form encoding does, CRLF, so a textarea reaches the server as a browser sends it. */
function toCrlf(value: string): string {
	return value.replace(/\r\n|\r|\n/g, '\r\n');
}

/** Why a submission is left to the browser for its method, target or opt-out, before its action is looked at. */
function getFormOwnershipReason(
	form: HTMLFormElement,
	submitter: HTMLElement | null,
	options: LinkNavigationPolicyOptions,
): 'non-get-method' | 'external-target' | 'explicit-reload' | null {
	const method = (readSubmissionAttribute(form, submitter, 'formmethod', 'method') ?? '').toLowerCase();
	if (method === 'post' || method === 'dialog') {
		return 'non-get-method';
	}

	const baseTarget = document.querySelector('base[target]')?.getAttribute('target');
	const target = (readSubmissionAttribute(form, submitter, 'formtarget', 'target') ?? baseTarget ?? '').toLowerCase();
	if (target && target !== '_self') {
		return 'external-target';
	}

	const reloadAttribute = options.reloadAttribute;
	if (reloadAttribute && (form.hasAttribute(reloadAttribute) || submitter?.hasAttribute(reloadAttribute))) {
		return 'explicit-reload';
	}

	return null;
}

/**
 * Returns the resolved same-origin href when SPA navigation should intercept the submission, otherwise `null`.
 */
export function getNavigableHrefFromSubmit(event: SubmitEvent, options: LinkNavigationPolicyOptions): string | null {
	const decision = getFormNavigationDecision(event, options);
	return decision.shouldIntercept ? decision.href : null;
}

/**
 * Returns whether a link is eligible for hover or viewport prefetch.
 */
export function shouldPrefetchLink(link: HTMLAnchorElement, options: LinkNavigationPolicyOptions): boolean {
	if (getLinkIneligibilityReason(link, options)) {
		return false;
	}

	return !isSamePageHref(getLinkNavigationHref(link));
}

/**
 * @remarks
 * Prefetch and SPA fetches request HTML. Only explicit `text/html` and
 * `application/xhtml+xml` responses are accepted; missing or asset types are rejected.
 */
export function isHtmlPageResponse(response: Response): boolean {
	const contentType = response.headers.get('Content-Type');
	if (!contentType) {
		return false;
	}

	const normalized = contentType.split(';')[0]?.trim().toLowerCase() ?? '';
	return normalized === 'text/html' || normalized === 'application/xhtml+xml';
}
