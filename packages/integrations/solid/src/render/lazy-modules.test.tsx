import { lazy, Loading } from 'solid-js';
import { describe, expect, it, vi } from 'vitest';
import { UNREADABLE_LAZY_PREFIX } from '../solid.constants.ts';
import { createDelivery } from '../test/delivery.ts';
import { renderFinished } from './finished-render.ts';
import { createLazyModules } from './lazy-modules.ts';

const Panel = () => <p>panel</p>;
const lazyPanel = (id: string) => lazy(async () => ({ default: Panel }), undefined, id);
const recorded = { url: '/assets/panel.js', imports: ['/assets/shared.js'] };

function render(id: string, lazyModules: ReturnType<typeof createLazyModules>) {
	const Lazy = lazyPanel(id);
	const { delivery } = createDelivery();
	return renderFinished({
		view: () => (
			<Loading>
				<Lazy />
			</Loading>
		),
		renderId: 'eco-1-',
		hydrates: true,
		lazy: lazyModules,
		delivery,
	});
}

describe('createLazyModules', () => {
	it.each([
		['at once', () => recorded],
		['later', async () => recorded],
	])('renders a component of lazy whose file is known %s, and lists it for the browser', async (_, resolve) => {
		const modules = createLazyModules(resolve, { preload: true });

		const html = await render('a', modules);

		expect(html).toContain('panel</p>');
		expect(html).toContain('_$HY.r["eco-1-');
		expect(html).toContain('/assets/panel.js');
		expect(modules.links()).toMatch(/rel="modulepreload" href="\/assets\/panel\.js"/);
		expect(modules.links()).toContain('href="/assets/shared.js"');
	});

	it('links no file for a root that does not load it with the page', async () => {
		const modules = createLazyModules(() => recorded, { preload: false });

		const html = await render('a', modules);

		expect(html).toContain('/assets/panel.js');
		expect(modules.links()).toBe('');
	});

	it.each([
		[
			'throws',
			() => {
				throw new Error('no such file');
			},
		],
		['rejects', () => Promise.reject(new Error('no such file'))],
	])('fails the render when the lookup of a file %s', async (_, resolve) => {
		vi.spyOn(console, 'error').mockImplementation(() => {});

		await expect(render('a', createLazyModules(resolve, { preload: true }))).rejects.toThrow('no such file');
	});

	it('names the place of a call it cannot read', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {});
		const resolve = vi.fn(() => recorded);

		await expect(
			render(`${UNREADABLE_LAZY_PREFIX}src/a.tsx:3`, createLazyModules(resolve, { preload: true })),
		).rejects.toThrow(/src\/a\.tsx:3 calls lazy\(\)/);
		expect(resolve).not.toHaveBeenCalled();
	});
});
