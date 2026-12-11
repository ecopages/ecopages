import { afterEach, describe, expect, it } from 'vitest';
import './index.ts';

/**
 * @remarks
 * The markup `DocsLayout` renders for a section with a landing page, in the sidebar it persists across client
 * navigations: the section title is a `menu-button` the sidebar's `matchActive` keeps in step with the URL.
 */
function renderSidebar(): { landing: HTMLAnchorElement; page: HTMLAnchorElement } {
	document.body.innerHTML = `
		<rui-sidebar match-active navigation-events="eco:page-load,eco:after-swap" collapsible="off">
			<div data-ref="root"><div data-ref="pane">
				<a class="docs-layout__section-link" data-ref="menu-button" href="/docs/guides">Guides</a>
				<a class="rui-sidebar__menu-button" data-ref="menu-button" href="/docs/guides/intro">Intro</a>
			</div></div>
		</rui-sidebar>`;
	return {
		landing: document.querySelector<HTMLAnchorElement>('.docs-layout__section-link')!,
		page: document.querySelector<HTMLAnchorElement>('.rui-sidebar__menu-button')!,
	};
}

async function navigate(path: string) {
	history.pushState(null, '', path);
	document.dispatchEvent(new Event('eco:page-load'));
	await new Promise((resolve) => requestAnimationFrame(resolve));
}

describe('the section landing link', () => {
	const start = location.pathname;
	afterEach(() => {
		history.replaceState(null, '', start);
		document.body.innerHTML = '';
	});

	it('loses aria-current on a client navigation from the landing page to a child page, and regains it back', async () => {
		await navigate('/docs/guides');
		const { landing, page } = renderSidebar();
		await new Promise((resolve) => requestAnimationFrame(resolve));
		expect(landing.getAttribute('aria-current')).toBe('page');

		await navigate('/docs/guides/intro');
		expect(landing.hasAttribute('aria-current')).toBe(false);
		expect(page.getAttribute('aria-current')).toBe('page');

		await navigate('/docs/guides');
		expect(landing.getAttribute('aria-current')).toBe('page');
		expect(page.hasAttribute('aria-current')).toBe(false);
	});
});
