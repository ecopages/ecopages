import { afterEach, describe, expect, it } from 'vitest';
import {
	applyViewTransitionNames,
	clearViewTransitionNames,
	ensureRootViewTransitionStyles,
	navigationHasNamedViewTransitions,
} from './view-transitions.ts';

describe('navigationHasNamedViewTransitions', () => {
	afterEach(() => {
		document.body.replaceChildren();
	});

	it('checks current or incoming document for named transition markup', () => {
		expect(navigationHasNamedViewTransitions(document, document)).toBe(false);
		document.body.innerHTML = '<div data-view-transition="x"></div>';
		expect(navigationHasNamedViewTransitions(document, document)).toBe(true);
		document.body.replaceChildren();
		const incoming = new DOMParser().parseFromString(
			'<html><body><div data-view-transition="hero"></div></body></html>',
			'text/html',
		);
		expect(navigationHasNamedViewTransitions(document, incoming)).toBe(true);
	});

	it('counts an element with a transition preset, which the preset stylesheet names', () => {
		document.body.innerHTML = '<main data-eco-transition="slide"></main>';
		expect(navigationHasNamedViewTransitions(document, new Document())).toBe(true);
		expect(navigationHasNamedViewTransitions(new Document(), document)).toBe(true);
	});
});

describe('ensureRootViewTransitionStyles', () => {
	afterEach(() => {
		document.getElementById('eco-vt-root-styles')?.remove();
		document.getElementById('eco-vt-dynamic-styles')?.remove();
		document.body.replaceChildren();
	});

	it('opts the document out of the root view-transition group without !important', () => {
		ensureRootViewTransitionStyles();

		const style = document.getElementById('eco-vt-root-styles');
		expect(style).not.toBeNull();
		expect(style?.hasAttribute('data-eco-persist')).toBe(true);
		expect(style?.textContent).toContain('view-transition-name: none');
		expect(style?.textContent).not.toContain('!important');
		expect(getComputedStyle(document.documentElement).viewTransitionName).toBe('none');
	});

	it('reuses a single style element', () => {
		ensureRootViewTransitionStyles();
		ensureRootViewTransitionStyles();

		expect(document.querySelectorAll('#eco-vt-root-styles')).toHaveLength(1);
	});
});

describe('applyViewTransitionNames with root styles', () => {
	afterEach(() => {
		document.getElementById('eco-vt-root-styles')?.remove();
		document.getElementById('eco-vt-dynamic-styles')?.remove();
		document.body.replaceChildren();
	});

	it('keeps root styles when clearing named morph styles', () => {
		ensureRootViewTransitionStyles();
		document.body.innerHTML = '<div data-view-transition="hero"></div>';
		applyViewTransitionNames();

		expect(document.getElementById('eco-vt-dynamic-styles')?.textContent).toContain('view-transition-old(hero)');
		expect(document.getElementById('eco-vt-root-styles')?.textContent).toContain('view-transition-name: none');

		clearViewTransitionNames();

		expect(document.getElementById('eco-vt-dynamic-styles')?.textContent).toBe('');
		expect(document.getElementById('eco-vt-root-styles')?.textContent).toContain('view-transition-name: none');
	});
});
