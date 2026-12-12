import { afterEach, describe, expect, it } from 'vitest';
import type { DocsColorSchemeOptions } from '../config/options.ts';
import { docsColorSchemeBootScript } from '../layouts/color-scheme.ts';
import { DocsThemeToggleElement } from './theme-toggle.ts';

function createToggle(colorScheme?: DocsColorSchemeOptions): DocsThemeToggleElement {
	const element = document.createElement('docs-theme-toggle') as DocsThemeToggleElement;
	if (colorScheme) element.setAttribute('color-scheme', JSON.stringify(colorScheme));
	document.body.appendChild(element);
	return element;
}

function choose(toggle: DocsThemeToggleElement, value: 'system' | 'light' | 'dark'): void {
	toggle.value = value;
	toggle.dispatchEvent(new CustomEvent('rui-change', { bubbles: true }));
}

const root = document.documentElement;
const initialUrl = window.location.href;

describe('DocsThemeToggleElement', () => {
	afterEach(() => {
		document.body.innerHTML = '';
		localStorage.clear();
		root.className = '';
		root.removeAttribute('data-theme');
		root.removeAttribute('data-color-scheme');
		history.replaceState(null, '', initialUrl);
	});

	it('moves every toggle on the page when one changes the colour scheme', async () => {
		const header = createToggle();
		const drawer = createToggle();
		await Promise.resolve();

		choose(drawer, 'dark');

		expect(root.classList.contains('dark')).toBe(true);
		expect(header.value).toBe('dark');
	});

	it("saves and marks the scheme as the site's colour-scheme options name", async () => {
		const toggle = createToggle({ storageKey: 'site-scheme', attribute: 'data-theme', classes: false });
		await Promise.resolve();

		choose(toggle, 'dark');

		expect(localStorage.getItem('site-scheme')).toBe('dark');
		expect(localStorage.getItem('rui-color-scheme')).toBeNull();
		expect(root.getAttribute('data-theme')).toBe('dark');
		expect(root.classList.contains('dark')).toBe(false);
	});

	it("shows the query parameter's scheme for the page, as the boot script does, without saving it", async () => {
		const colorScheme = { storageKey: 'site-scheme', queryKey: 'theme' };
		localStorage.setItem('site-scheme', 'light');
		history.replaceState(null, '', '?theme=dark');

		new Function(docsColorSchemeBootScript({ colorScheme }))();
		expect(root.classList.contains('dark')).toBe(true);

		const toggle = createToggle(colorScheme);
		await Promise.resolve();

		expect(toggle.value).toBe('dark');
		expect(root.classList.contains('dark')).toBe(true);
		expect(localStorage.getItem('site-scheme')).toBe('light');
	});

	it('ignores a query value that is not a scheme', async () => {
		localStorage.setItem('site-scheme', 'light');
		history.replaceState(null, '', '?theme=sepia');

		const toggle = createToggle({ storageKey: 'site-scheme', queryKey: 'theme' });
		await Promise.resolve();

		expect(toggle.value).toBe('light');
		expect(root.classList.contains('light')).toBe(true);
	});
});
