import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildDefaultErrorHtml, DEFAULT_ERROR_PAGE_CLASS_NAMES } from './default-error-pages.ts';

vi.mock('../../env.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('../../env.ts')>()),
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

	it.each([
		['the stack', { stack: STACK }, STACK],
		['the message of an error with no stack', { message: 'render failed' }, 'render failed'],
	])('says so and selects %s when the copy command fails too', async (_case, details, selected) => {
		const { page, button } = await openErrorPage(details);
		vi.spyOn(page.document, 'execCommand').mockReturnValue(false);

		button.click();

		await vi.waitFor(() => expect(button.textContent).toContain('Not copied, text selected'));
		expect(button.classList.contains(names.copyButtonFailed)).toBe(true);
		expect(page.getSelection()?.toString()).toBe(selected);
	});
});
