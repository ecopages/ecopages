import { eco } from '@ecopages/core';
import type { PageQuery } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { AutoSuspense } from '@kitajs/html/suspense';
import { ReactCounter } from '@/components/react-counter.react';
import { holdContent } from '@/data/streaming-gates';
import { BaseLayout } from '@/layouts/base-layout';

async function LateIsland({ query }: { query?: PageQuery }) {
	await holdContent(query, 'island', 1200);
	return (
		<section class="card space-y-3" data-testid="stream-island">
			<p>This React counter arrived late and hydrates like any other.</p>
			<EcoEmbed component={ReactCounter} props={{}} />
		</section>
	);
}

export default eco.page({
	layout: BaseLayout,
	cache: 'dynamic',
	stream: true,
	dependencies: { components: [ReactCounter] },
	metadata: () => ({ title: 'Mixed streaming', description: 'A React Component inside late Kita content.' }),
	render: ({ query }) => (
		<div class="page" data-testid="page-streaming-mixed">
			<h1 class="page-title">Mixed streaming</h1>
			<section class="page-section">
				<h2 class="section-title">A React island in late Kita content</h2>
				<p class="page-lead">The counter arrives with the late content and then hydrates.</p>
				<AutoSuspense
					fallback={
						<p class="card animate-pulse text-muted" data-testid="stream-island-fallback">
							Loading the React counter
						</p>
					}
				>
					<LateIsland query={query} />
				</AutoSuspense>
			</section>
		</div>
	),
});
