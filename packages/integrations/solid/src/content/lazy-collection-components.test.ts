import { eco, type EcoComponent } from '@ecopages/core';
import { requireAppRuntime } from '@ecopages/core/integration';
import { createTestAppConfig } from '@ecopages/testing';
import { type JSX, renderToStream } from '@solidjs/web';
import { describe, expect, it, vi } from 'vitest';
import { createLazyModules } from '../render/lazy-modules.ts';
import { prepareView } from '../render/solid-root.ts';
import { COLLECTION_ENTRY_PREFIX } from '../solid.constants.ts';
import { createLazyCollectionComponents } from './lazy-collection-components.ts';

describe('createLazyCollectionComponents', () => {
	it('reuses one lazy component per slug and emits the entry browser module in the asset manifest', async () => {
		const postFile = 'src/content/posts/hello.mdx';
		const Post = eco.component<Record<string, unknown>, JSX.Element>({
			identity: { id: 'hello', file: postFile, integration: 'solid' },
			integration: 'solid',
			render: () => 'Hello from post',
		});
		const loadComponent = Object.assign(
			vi.fn(async (slug: string) => {
				expect(slug).toBe('hello');
				return Post;
			}),
			{ collection: 'posts' },
		);

		const posts = createLazyCollectionComponents(loadComponent);
		const First = posts.get('hello');
		expect(posts.get('hello')).toBe(First);

		const resolvedIds: string[] = [];
		const lazyModules = createLazyModules(
			(id) => {
				resolvedIds.push(id);
				return { url: '/assets/hello-post.js', imports: ['/assets/shared.js'] };
			},
			{ preload: true },
		);

		const html = await renderToStream(() => First({}), {
			renderId: 'eco-1-',
			...lazyModules.options(() => {}),
		});

		expect(loadComponent).toHaveBeenCalledTimes(1);
		expect(resolvedIds).toEqual([`${COLLECTION_ENTRY_PREFIX}${postFile}`]);
		expect(html).toContain('Hello from post');
		expect(html).toContain('/assets/hello-post.js');
		expect(lazyModules.links()).toContain('/assets/hello-post.js');
		expect(lazyModules.links()).toContain('/assets/shared.js');
	});

	it('resolves collection entry assets from the production ledger through prepareView', async () => {
		const postFile = 'src/content/posts/guide.mdx';
		const Post = eco.component<Record<string, unknown>, JSX.Element>({
			identity: { id: 'guide', file: postFile, integration: 'solid' },
			integration: 'solid',
			render: () => 'Guide body',
		});
		const posts = createLazyCollectionComponents(Object.assign(async () => Post, { collection: 'posts' }));
		const Page = eco.page<object, JSX.Element>({
			identity: { id: 'page', file: 'src/pages/posts/[slug].tsx', integration: 'solid' },
			integration: 'solid',
			render: () => posts.get('guide')({}),
		}) as unknown as EcoComponent;

		const appConfig = await createTestAppConfig({ rootDir: '/app' });
		vi.spyOn(requireAppRuntime(appConfig).processedAssets, 'lookupEntrySource').mockImplementation((key) => {
			if (key === 'src/pages/posts/[slug].tsx') return { srcUrl: '/assets/slug-page.js' } as never;
			if (key === postFile)
				return { srcUrl: '/assets/guide-entry.js', preloadImports: ['/assets/chunk.js'] } as never;
			return undefined;
		});

		const prepared = await prepareView(
			appConfig,
			{ component: Page, props: {}, documentPart: 'page', hydrates: true },
			'eco-2-',
			{},
		);
		const html = await renderToStream(prepared.view as () => JSX.Element, {
			renderId: 'eco-2-',
			...prepared.lazy!.options(() => {}),
		});

		expect(html).toContain('Guide body');
		expect(html).toContain('/assets/guide-entry.js');
		expect(prepared.lazy!.links()).toContain('/assets/guide-entry.js');
		expect(prepared.lazy!.links()).toContain('/assets/chunk.js');
	});

	it('fails with an actionable error when a collection entry has no built browser module in production', async () => {
		const postFile = 'src/content/posts/unbuilt.mdx';
		const Post = eco.component<Record<string, unknown>, JSX.Element>({
			identity: { id: 'unbuilt', file: postFile, integration: 'solid' },
			integration: 'solid',
			render: () => 'Unbuilt body',
		});
		const posts = createLazyCollectionComponents(Object.assign(async () => Post, { collection: 'posts' }));
		const Page = eco.page<object, JSX.Element>({
			identity: { id: 'page', file: 'src/pages/posts/[slug].tsx', integration: 'solid' },
			integration: 'solid',
			render: () => posts.get('unbuilt')({}),
		}) as unknown as EcoComponent;

		const appConfig = await createTestAppConfig({ rootDir: '/app' });
		vi.spyOn(requireAppRuntime(appConfig).processedAssets, 'lookupEntrySource').mockImplementation((key) =>
			key === 'src/pages/posts/[slug].tsx' ? ({ srcUrl: '/assets/slug-page.js' } as never) : undefined,
		);

		const prepared = await prepareView(
			appConfig,
			{ component: Page, props: {}, documentPart: 'page', hydrates: true },
			'eco-3-',
			{},
		);
		let manifestError: unknown;
		await renderToStream(prepared.view as () => JSX.Element, {
			renderId: 'eco-3-',
			...prepared.lazy!.options((error) => {
				manifestError = error;
			}),
		});

		expect(manifestError).toBeInstanceOf(Error);
		expect((manifestError as Error).message).toContain(postFile);
		expect((manifestError as Error).message).toContain('getEntryDependencies');
	});
});
