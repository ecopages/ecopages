import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import siteHeaderStylesheet from './site-header.css?raw';

describe('site-header.css', () => {
	let style: HTMLStyleElement;
	let header: HTMLElement;
	let overlay: HTMLElement;

	beforeEach(() => {
		style = document.createElement('style');
		style.textContent = siteHeaderStylesheet;
		document.head.append(style);

		header = document.createElement('header');
		header.className = 'docs-site-header';
		header.innerHTML = '<div class="docs-site-header__inner">Header</div>';
		overlay = document.createElement('div');
		overlay.style.cssText = 'position: fixed; inset: 0;';
		header.append(overlay);
		document.body.append(header);
	});

	afterEach(() => {
		header.remove();
		style.remove();
	});

	it('lets a fixed descendant, such as the search palette overlay, cover the viewport', () => {
		expect(header.getBoundingClientRect().height).toBeLessThan(window.innerHeight);
		expect(overlay.getBoundingClientRect().height).toBe(window.innerHeight);
		expect(overlay.getBoundingClientRect().width).toBe(document.documentElement.clientWidth);
	});

	it('keeps the blur on a pseudo-element behind the header content', () => {
		expect(getComputedStyle(header).backdropFilter).toBe('none');

		const backdrop = getComputedStyle(header, '::before');
		expect(backdrop.backdropFilter).toBe('blur(8px)');
		expect(backdrop.position).toBe('absolute');
	});
});
