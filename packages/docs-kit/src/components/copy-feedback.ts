const copyStatusSelector = '[data-copy-status]';

/** How long a copy button holds its `data-copy-state` and how long the live region keeps the result. */
export const COPY_FEEDBACK_MS = 1200;

/**
 * @remarks
 * Screen readers ignore a live region write that leaves its text unchanged, so a repeated result is
 * written after the region has been empty for this long.
 */
const REANNOUNCE_DELAY_MS = 100;

const resetTimers = new WeakMap<HTMLElement, number>();
let statusTimer: number | undefined;

/**
 * @remarks
 * `document.activeElement` names the shadow host when focus is inside a shadow root, and focusing the host does not
 * give focus back, so each open shadow root is followed down to the focused element.
 */
function deepActiveElement(): HTMLElement | null {
	let element = document.activeElement as HTMLElement | null;
	while (element?.shadowRoot?.activeElement) element = element.shadowRoot.activeElement as HTMLElement;
	return element;
}

/**
 * @remarks
 * `execCommand('copy')` is the fallback for browsers without the async Clipboard API. It reports
 * failure by returning `false`, not by throwing. Selecting the textarea moves focus, so focus goes
 * back to the element that had it just before, which is not always the one that started the copy:
 * a caller may await something first, and the user may move on meanwhile.
 */
export async function copyTextToClipboard(text: string): Promise<void> {
	if (navigator.clipboard?.writeText) {
		await navigator.clipboard.writeText(text);
		return;
	}

	const focused = deepActiveElement();
	const textarea = document.createElement('textarea');
	textarea.value = text;
	textarea.setAttribute('readonly', '');
	textarea.style.position = 'fixed';
	textarea.style.opacity = '0';
	document.body.append(textarea);
	try {
		textarea.select();
		if (!document.execCommand('copy')) {
			throw new Error('Copy command was rejected');
		}
	} finally {
		textarea.remove();
		focused?.focus({ preventScroll: true });
	}
}

/**
 * Writes a copy result into the docs layout's live region (`data-copy-status`) and clears it after the feedback
 * period.
 *
 * @remarks
 * The region is looked up on each call because browser-router navigation can replace it.
 */
function announce(message: string): void {
	const region = document.querySelector<HTMLElement>(copyStatusSelector);
	if (!region) return;

	window.clearTimeout(statusTimer);
	const write = () => {
		region.textContent = message;
		statusTimer = window.setTimeout(() => {
			region.textContent = '';
		}, COPY_FEEDBACK_MS);
	};

	if (region.textContent === '') {
		write();
		return;
	}

	region.textContent = '';
	statusTimer = window.setTimeout(write, REANNOUNCE_DELAY_MS);
}

/**
 * Shows a copy result on `trigger` as `data-copy-state` and announces `message`.
 *
 * @remarks
 * The trigger keeps its accessible name and its icons; the result is `data-copy-state` for `copy-button.css` and the
 * live region for assistive technology. A repeated result removes the state and forces a reflow before setting it
 * again, so the one-shot animation runs again instead of continuing.
 */
export function showCopyFeedback(trigger: HTMLElement, isError: boolean, message: string): void {
	window.clearTimeout(resetTimers.get(trigger));

	trigger.removeAttribute('data-copy-state');
	void trigger.offsetWidth;
	trigger.dataset.copyState = isError ? 'error' : 'copied';
	announce(message);

	resetTimers.set(
		trigger,
		window.setTimeout(() => {
			resetTimers.delete(trigger);
			trigger.removeAttribute('data-copy-state');
		}, COPY_FEEDBACK_MS),
	);
}
