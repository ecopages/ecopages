import { afterEach, describe, expect, it, vi } from 'vitest';
import './error-diagnostics.script.tsx';

afterEach(() => {
	document.body.innerHTML = '';
	vi.restoreAllMocks();
});

describe('radiant-error-diagnostics', () => {
	it('keeps focus on its button after copying without the Clipboard API', async () => {
		vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue(undefined as unknown as Clipboard);
		const execCommand = vi.spyOn(document, 'execCommand').mockReturnValue(true);
		const element = document.createElement('radiant-error-diagnostics');
		element.setAttribute('message', 'Boom');
		document.body.append(element);
		const button = await vi.waitFor(() => {
			const found = element.querySelector('button');
			if (!found) throw new Error('Expected the copy button');
			return found;
		});
		button.focus();

		button.click();

		await vi.waitFor(() => expect(button.textContent).toContain('Copied'));
		expect(execCommand).toHaveBeenCalledWith('copy');
		expect(document.activeElement).toBe(button);
	});
});
