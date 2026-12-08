import { describe, expect, test } from 'vitest';
import type { FileRouteMiddleware } from '../types/contracts.ts';
import { eco } from './eco.browser.ts';

describe('browser eco facade', () => {
	test('refuses eco.file(), since a Generated File runs only at build time', () => {
		expect(() => eco.file({ content: () => 'x' })).toThrow('never in the browser');
	});

	test('creates browser-safe page components without server runtime imports', () => {
		const Layout = eco.layout({
			render: ({ children }) => `<main>${children ?? ''}</main>`,
		});

		const paths = async () => [{ params: { slug: 'intro' } }];
		const metadata = async () => ({ title: 'Docs', description: 'Docs page' });
		const middleware: FileRouteMiddleware[] = [async (_ctx, next) => next()];

		const Page = eco.page({
			layout: Layout,
			dependencies: {
				components: [Layout],
			},
			cache: 'dynamic',
			paths,
			metadata,
			middleware,
			render: () => '<article>Docs</article>',
		});

		expect(Page({})).toBe('<article>Docs</article>');
		expect(Page.config?.layouts).toEqual([Layout]);
		expect(Page.config?.dependencies?.components).toEqual([Layout]);
		expect(Page.paths).toBe(paths);
		expect(Page.metadata).toBe(metadata);
		expect(Page.middleware).toBe(middleware);
	});
});
