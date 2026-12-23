/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { pageCacheDemo } from '@/data/page-cache-demo';
import { getPageTestId } from '@/data/primary-links';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page<{ renderedAt: string }, JsxRenderable>({
	layout: BaseLayout,
	cache: { revalidate: pageCacheDemo.revalidateSeconds, tags: [pageCacheDemo.tag] },
	dependencies: { scripts: ['./page-cache.script.ts'] },
	metadata: () => ({
		title: 'Page cache',
		description: 'A Page the server keeps for a few seconds, or until its cache tag is invalidated.',
	}),
	props: () => ({ renderedAt: new Date().toISOString() }),
	render: ({ renderedAt }) => (
		<div class="page" data-testid={getPageTestId('/patterns/page-cache')}>
			<header class="page-header">
				<h1 class="page-title">Page cache</h1>
				<p class="page-lead">
					The server reuses this Page for {pageCacheDemo.revalidateSeconds} seconds. The next request after
					that still gets the old copy, while the server renders a new one.
				</p>
				<p class="page-lead">
					The page cache is off under <span class="font-mono">ecopages dev</span>, so there every load renders
					the Page again. Run <span class="font-mono">ecopages start</span> to see it work.
				</p>
			</header>
			<section class="page-section">
				<h2 class="section-title">This copy</h2>
				<p class="text-sm leading-6">
					Rendered at{' '}
					<time class="font-mono break-all" datetime={renderedAt} data-testid="page-cache-rendered-at">
						{renderedAt}
					</time>
				</p>
				<p class="page-lead">
					The button invalidates the tag <code>{pageCacheDemo.tag}</code> and reloads, so you get a new copy
					at once. Anyone can press it, because this is a demo. A real endpoint checks a secret first, as the{' '}
					<a class="text-link" href="https://ecopages.app/docs/server/caching#on-demand-invalidation">
						caching guide
					</a>{' '}
					shows.
				</p>
				<button type="button" class="button rounded-md" data-invalidate-path={pageCacheDemo.invalidatePath}>
					Invalidate the tag
				</button>
				<p class="text-sm leading-6" role="status" data-invalidate-status></p>
			</section>
		</div>
	),
});
