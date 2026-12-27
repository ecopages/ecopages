import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildDefaultErrorHtml, DEFAULT_ERROR_PAGE_CLASS_NAMES } from './default-error-pages.ts';

vi.mock('../../environment.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../environment.ts')>()),
	isDevelopmentRuntime: () => true,
}));

const STACK = 'Error: render failed\n    at Page (/app/page.tsx:1:1)';
const names = DEFAULT_ERROR_PAGE_CLASS_NAMES;

/** Shows the built-in 500 page in a frame of its own, whose clipboard refuses every write. */
async function openErrorPage(details: { message?: string; stack?: string }) {
	const frame = document.createElement('iframe');
	const loaded = new Promise((resolve) => frame.addEventListener('load', resolve, { once: true }));
	frame.srcdoc = buildDefaultErrorHtml(500, details);
	document.body.append(frame);
	await loaded;
	const page = frame.contentWindow!;
	const writeText = vi.fn(() => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError')));
	Object.defineProperty(page.navigator, 'clipboard', { configurable: true, value: { writeText } });
	return { page, button: page.document.querySelector('button')!, writeText };
}

describe('the copy button of the built-in error page, when clipboard access is denied', () => {
	afterEach(() => {
		document.querySelector('iframe')?.remove();
	});

	it('copies with the copy command', async () => {
		const { page, button, writeText } = await openErrorPage({ stack: STACK });
		const execCommand = vi.spyOn(page.document, 'execCommand').mockReturnValue(true);

		button.click();

		await vi.waitFor(() => expect(button.textContent).toContain('Copied'));
		expect(writeText).toHaveBeenCalledWith(`Stack:\n${STACK}`);
		expect(execCommand).toHaveBeenCalledWith('copy');
	});

	it('keeps the focus and the selection the copy command replaces', async () => {
		const { page, button } = await openErrorPage({ stack: STACK });
		const copied = vi.fn(() => page.document.activeElement?.localName === 'textarea');
		vi.spyOn(page.document, 'execCommand').mockImplementation(copied);
		const title = page.document.querySelector('h1')!;
		page.getSelection()!.selectAllChildren(title);
		button.focus();

		button.click();

		await vi.waitFor(() => expect(button.textContent).toContain('Copied'));
		expect(copied).toHaveReturnedWith(true);
		expect(page.document.activeElement).toBe(button);
		expect(page.getSelection()?.toString()).toBe(title.textContent);
	});

	it.each([
		['stack', 'an error', { stack: STACK }, STACK],
		['stack', 'an error whose message is shown apart', { message: 'Page not ready', stack: STACK }, STACK],
		['message', 'an error with no stack', { message: 'render failed' }, 'render failed'],
	])('selects the %s of %s and says so when the copy command fails too', async (part, _error, details, selected) => {
		const { page, button } = await openErrorPage(details);
		vi.spyOn(page.document, 'execCommand').mockReturnValue(false);
		button.focus();

		button.click();

		await vi.waitFor(() => expect(button.textContent).toContain(`Not copied, ${part} selected`));
		expect(button.getAttribute('aria-label')).toContain(`The error ${part} is selected`);
		expect(page.document.activeElement).toBe(button);
		expect(button.classList.contains(names.copyButtonFailed)).toBe(true);
		expect(page.getSelection()?.toString()).toBe(selected);
	});
});
