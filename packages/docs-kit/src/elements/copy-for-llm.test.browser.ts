import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { DocsCopyForLlmElement } from './copy-for-llm.tsx';

function resetDom(): void {
	document.body.innerHTML = '';
}

async function createCopyForLlm(options: { llmUrl?: string; label?: string } = {}): Promise<{
	element: DocsCopyForLlmElement;
	button: HTMLButtonElement;
}> {
	const element = document.createElement('docs-copy-for-llm') as DocsCopyForLlmElement;
	element.llmUrl = options.llmUrl ?? '/docs/getting-started/introduction.md';
	element.label = options.label ?? 'Copy for LLM';

	document.body.appendChild(element);

	await vi.waitFor(() => {
		const button = element.querySelector<HTMLButtonElement>('[data-testid="copy-for-llm"]');
		if (!button) {
			throw new Error('Expected copy button after render');
		}
	});

	const button = element.querySelector<HTMLButtonElement>('[data-testid="copy-for-llm"]');
	if (!button) {
		throw new Error('Expected copy button in light DOM');
	}

	return { element, button };
}

describe('DocsCopyForLlmElement', () => {
	beforeEach(() => {
		resetDom();
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => ({
				ok: true,
				text: async () => '# Docs page',
			})),
		);
		vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
	});

	afterEach(() => {
		resetDom();
		vi.restoreAllMocks();
		vi.useRealTimers();
	});

	it('renders as a small RuiButton', async () => {
		const { button } = await createCopyForLlm();

		expect(button.classList.contains('rui-button')).toBe(true);
		expect(button.classList.contains('rui-button--sm')).toBe(true);
	});

	it('copies markdown and shows the copied state', async () => {
		const { button } = await createCopyForLlm();
		await userEvent.click(button);

		await vi.waitFor(() => {
			expect(button.dataset.copied).toBe('true');
		});
		expect(button.dataset.copyError).toBe('false');
		expect(navigator.clipboard.writeText).toHaveBeenCalledWith('# Docs page');
		expect(document.querySelector('.docs-copy-for-llm__status')?.textContent).toBe('Page copied for LLM');
	});

	it('copies without the Clipboard API when the twin arrives after the click has dispatched', async () => {
		vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue(undefined as unknown as Clipboard);
		const execCommand = vi.spyOn(document, 'execCommand').mockReturnValue(true);
		vi.mocked(fetch).mockImplementationOnce(
			() => new Promise((resolve) => setTimeout(() => resolve(new Response('# Docs page')), 0)),
		);
		const { button } = await createCopyForLlm();
		await userEvent.click(button);

		await vi.waitFor(() => {
			expect(execCommand).toHaveBeenCalledWith('copy');
			expect(button.dataset.copied).toBe('true');
		});
		expect(button.dataset.copyError).toBe('false');
	});

	it.each(['Clipboard API', 'execCommand fallback'])(
		'keeps focus on the button while it copies through the %s',
		async (path) => {
			if (path === 'execCommand fallback') {
				vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue(undefined as unknown as Clipboard);
				vi.spyOn(document, 'execCommand').mockReturnValue(true);
			}
			let respond: (response: Response) => void = () => {};
			vi.mocked(fetch).mockImplementationOnce(() => new Promise((resolve) => (respond = resolve)));
			const { button } = await createCopyForLlm();
			button.focus();
			await userEvent.keyboard('{Enter}');

			await vi.waitFor(() => {
				expect(button.getAttribute('aria-disabled')).toBe('true');
			});
			await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
			expect(document.activeElement).toBe(button);

			await userEvent.keyboard('{Enter}');
			expect(fetch).toHaveBeenCalledTimes(1);

			respond(new Response('# Docs page'));
			await vi.waitFor(() => {
				expect(button.dataset.copied).toBe('true');
			});
			expect(document.activeElement).toBe(button);
			expect(button.hasAttribute('aria-disabled')).toBe(false);
		},
	);

	it.each(['another control', 'nowhere'])(
		'leaves focus where the user moved it during the fetch: %s',
		async (destination) => {
			vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue(undefined as unknown as Clipboard);
			const execCommand = vi.spyOn(document, 'execCommand').mockReturnValue(true);
			let respond: (response: Response) => void = () => {};
			vi.mocked(fetch).mockImplementationOnce(() => new Promise((resolve) => (respond = resolve)));
			const { button } = await createCopyForLlm();
			const other = document.body.appendChild(document.createElement('button'));
			button.focus();
			await userEvent.keyboard('{Enter}');
			await vi.waitFor(() => expect(fetch).toHaveBeenCalled());

			if (destination === 'another control') other.focus();
			else button.blur();
			const movedTo = document.activeElement;
			respond(new Response('# Docs page'));

			await vi.waitFor(() => {
				expect(button.dataset.copied).toBe('true');
			});
			expect(execCommand).toHaveBeenCalledWith('copy');
			expect(document.activeElement).toBe(movedTo);
		},
	);

	it('shows an error state when the fetch fails', async () => {
		vi.mocked(fetch).mockResolvedValueOnce({
			ok: false,
			text: async () => '',
		} as Response);

		const { button } = await createCopyForLlm();
		await userEvent.click(button);

		await vi.waitFor(() => {
			expect(button.dataset.copyError).toBe('true');
		});
		expect(button.dataset.copied).toBe('false');
		expect(navigator.clipboard.writeText).not.toHaveBeenCalled();
		expect(document.querySelector('.docs-copy-for-llm__status')?.textContent).toBe('Could not copy page');
	});

	it('resets copied state after navigation swap', async () => {
		const { button } = await createCopyForLlm();
		await userEvent.click(button);

		await vi.waitFor(() => {
			expect(button.dataset.copied).toBe('true');
		});

		document.dispatchEvent(new CustomEvent('eco:after-swap'));

		await vi.waitFor(() => {
			expect(button.dataset.copied).toBe('false');
		});
		expect(button.dataset.copyError).toBe('false');
	});

	it('does nothing when llm-url is missing', async () => {
		const { button } = await createCopyForLlm({ llmUrl: '' });
		await userEvent.click(button);

		expect(fetch).not.toHaveBeenCalled();
		expect(button.dataset.copied).not.toBe('true');
	});
});
