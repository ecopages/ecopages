import { afterEach, describe, expect, it, vi } from 'vitest';
import { copyTextToClipboard } from './copy-feedback.ts';

afterEach(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	document.body.innerHTML = '';
});

function shadowRootIn(parent: ParentNode & Node): ShadowRoot {
	const host = document.createElement('div');
	parent.appendChild(host);
	return host.attachShadow({ mode: 'open' });
}

describe('copyTextToClipboard without the Clipboard API', () => {
	it.each([
		['an open shadow root', 1],
		['nested open shadow roots', 2],
	])('gives focus back to a button in %s', async (_name, depth) => {
		vi.stubGlobal('navigator', { clipboard: undefined });
		const execCommand = vi.spyOn(document, 'execCommand').mockReturnValue(true);
		let root = shadowRootIn(document.body);
		for (let level = 1; level < depth; level++) root = shadowRootIn(root);
		const button = root.appendChild(document.createElement('button'));
		button.focus();

		await copyTextToClipboard('echo hi');

		expect(execCommand).toHaveBeenCalledWith('copy');
		expect(root.activeElement).toBe(button);
	});
});
