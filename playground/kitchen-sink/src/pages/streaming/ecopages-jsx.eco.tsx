/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';
import type { PageQuery } from '@ecopages/core';
import { Loading, type JsxRenderable } from '@ecopages/jsx';
import { RadiantCounterComponent } from '@/components/radiant-counter.eco';
import { holdContent } from '@/data/streaming-gates';
import { BaseLayout } from '@/layouts/base-layout';

type PartProps = { query?: PageQuery };

const Inventory = async ({ query }: PartProps) => {
	await holdContent(query, 'inventory', 800);
	return (
		<section class="card space-y-3" data-testid="stream-inventory">
			<p>Inventory: 12 lanterns in stock</p>
			<RadiantCounterComponent id="stream-radiant" />
		</section>
	);
};

const Prices = async ({ query }: PartProps): Promise<JsxRenderable> => {
	await holdContent(query, 'prices', 1600);
	throw new Error('The price service is down. This failure is part of the streaming demo.');
};

export default eco.page<{}, JsxRenderable>({
	layout: BaseLayout,
	cache: 'dynamic',
	stream: true,
	dependencies: { components: [RadiantCounterComponent] },
	metadata: () => ({ title: 'Ecopages JSX streaming', description: 'Loading on a streamed Ecopages JSX Page.' }),
	render: ({ query }) => (
		<div class="space-y-6" data-testid="page-streaming-ecopages-jsx">
			<h1 class="font-display text-4xl font-semibold tracking-tight">Ecopages JSX streaming</h1>
			<Loading
				fallback={
					<p class="card animate-pulse text-muted" data-testid="stream-inventory-fallback">
						Loading the inventory
					</p>
				}
			>
				<Inventory query={query} />
			</Loading>
			<Loading
				fallback={
					<p class="card animate-pulse text-muted" data-testid="stream-prices-fallback">
						Loading the prices
					</p>
				}
				error={
					<p class="card" data-testid="stream-prices-error">
						Prices are unavailable
					</p>
				}
			>
				<Prices query={query} />
			</Loading>
		</div>
	),
});
