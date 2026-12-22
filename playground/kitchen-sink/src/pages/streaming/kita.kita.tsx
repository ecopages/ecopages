import { eco } from '@ecopages/core';
import type { PageQuery } from '@ecopages/core';
import { AutoSuspense } from '@kitajs/html/suspense';
import { KitaCounter } from '@/components/kita-counter.kita';
import { holdContent } from '@/data/streaming-gates';
import { BaseLayout } from '@/layouts/base-layout';

type PartProps = { query?: PageQuery };

async function Forecast({ query }: PartProps) {
	await holdContent(query, 'forecast', 800);
	return (
		<section class="card space-y-3" data-testid="stream-forecast">
			<p>Forecast: clear skies over Kamakura</p>
			<KitaCounter />
		</section>
	);
}

async function Tides({ query }: PartProps) {
	await holdContent(query, 'tides', 1600);
	return (
		<section class="card" data-testid="stream-tides">
			<p>Tides: high water at 14:20</p>
		</section>
	);
}

export default eco.page({
	layout: BaseLayout,
	cache: 'dynamic',
	stream: true,
	dependencies: { components: [KitaCounter] },
	metadata: () => ({ title: 'Kita streaming', description: 'AutoSuspense on a streamed Kita Page.' }),
	render: ({ query }) => (
		<div class="space-y-6" data-testid="page-streaming-kita">
			<h1 class="font-display text-4xl font-semibold tracking-tight">Kita streaming</h1>
			<AutoSuspense
				fallback={
					<p class="card animate-pulse text-muted" data-testid="stream-forecast-fallback">
						Loading the forecast
					</p>
				}
			>
				<Forecast query={query} />
			</AutoSuspense>
			<AutoSuspense
				fallback={
					<p class="card animate-pulse text-muted" data-testid="stream-tides-fallback">
						Loading the tides
					</p>
				}
			>
				<Tides query={query} />
			</AutoSuspense>
		</div>
	),
});
