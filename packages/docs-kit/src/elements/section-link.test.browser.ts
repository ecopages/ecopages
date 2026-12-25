import { afterEach, describe, expect, it } from 'vitest';
import '../css/docs-layout.css';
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

function navigate(path: string) {
	history.pushState(null, '', path);
	document.dispatchEvent(new Event('eco:page-load'));
}

describe('the section landing link', () => {
	const start = location.pathname;
	afterEach(() => {
		history.replaceState(null, '', start);
		document.body.innerHTML = '';
	});

	it('loses aria-current on a client navigation from the landing page to a child page, and regains it back', async () => {
		navigate('/docs/guides');
		const { landing, page } = renderSidebar();
		const current = (link: HTMLAnchorElement) => expect.poll(() => link.getAttribute('aria-current'));
		await current(landing).toBe('page');

		navigate('/docs/guides/intro');
		await current(landing).toBeNull();
		await current(page).toBe('page');

		navigate('/docs/guides');
		await current(landing).toBe('page');
		await current(page).toBeNull();
	});

	it("has no marker of the sidebar's active menu button, which is not placed for a title", async () => {
		navigate('/docs/guides');
		const { landing } = renderSidebar();
		await expect.poll(() => landing.getAttribute('aria-current')).toBe('page');
		expect(getComputedStyle(landing, '::before').content).toBe('none');

		navigate('/docs/guides/intro');
		const { page } = renderSidebar();
		await expect.poll(() => page.getAttribute('aria-current')).toBe('page');
		expect(getComputedStyle(page, '::before').content).toBe('""');
	});
});
