import { afterEach, describe, expect, it } from 'vitest';
import { DocsThemeToggleElement } from './theme-toggle.ts';

function createToggle(): DocsThemeToggleElement {
	const element = document.createElement('docs-theme-toggle') as DocsThemeToggleElement;
	document.body.appendChild(element);
	return element;
}

describe('DocsThemeToggleElement', () => {
	afterEach(() => {
		document.body.innerHTML = '';
		localStorage.clear();
		document.documentElement.className = '';
	});

	it('moves every toggle on the page when one changes the colour scheme', async () => {
		const header = createToggle();
		const drawer = createToggle();
		await Promise.resolve();

		drawer.value = 'dark';
		drawer.dispatchEvent(new CustomEvent('rui-change', { bubbles: true }));

		expect(document.documentElement.classList.contains('dark')).toBe(true);
		expect(header.value).toBe('dark');
	});
});
