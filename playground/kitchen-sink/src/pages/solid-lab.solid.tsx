/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/solid/eco-embed';
import type { JSX } from '@solidjs/web';
import { createMemo, createSignal, For } from 'solid-js';
import { KitaCounter } from '@/components/kita-counter.kita';
import { LitCounter } from '@/components/lit-counter.lit';
import { RadiantCounterComponent } from '@/components/radiant-counter.eco';
import { ReactCounter } from '@/components/react-counter.react';
import { SolidCounter } from '@/components/solid-counter.solid';
import { getPageTestId, getRouteLinkTestId } from '@/data/primary-links';
import { BaseLayout } from '@/layouts/base-layout';

const STATIONS = ['Kamakura', 'Hase', 'Enoshima', 'Fujisawa'];

function StationFilter() {
	const [query, setQuery] = createSignal('');
	const found = createMemo(() => STATIONS.filter((name) => name.toLowerCase().includes(query().toLowerCase())));

	return (
		<div class="card space-y-3">
			<label class="block text-sm">
				Filter the stations
				<input
					class="ml-3 rounded border border-border bg-background px-2 py-1"
					type="search"
					value={query()}
					onInput={(event) => setQuery(event.currentTarget.value)}
				/>
			</label>
			<p data-testid="station-count">{found().length} found</p>
			<ul data-testid="stations">
				<For each={found()}>{(name) => <li>{name}</li>}</For>
			</ul>
		</div>
	);
}

export default eco.page<object, JSX.Element>({
	layout: BaseLayout,
	dependencies: { components: [KitaCounter, LitCounter, RadiantCounterComponent, ReactCounter] },
	metadata: () => ({ title: 'Solid Lab', description: 'A Solid Page in a Kita Layout.' }),
	render: () => (
		<div class="page" data-testid={getPageTestId('/solid-lab')}>
			<header class="page-header">
				<h1 class="page-title">Solid page</h1>
				<p class="page-lead">
					Solid renders this Page on the server and takes over its elements in the browser.
				</p>
			</header>
			<section class="page-section">
				<h2 class="section-title">State</h2>
				<div class="flex flex-wrap gap-3">
					<SolidCounter />
					<SolidCounter start={5} />
				</div>
				<StationFilter />
			</section>
			<section class="page-section">
				<h2 class="section-title">Components of the other Integrations</h2>
				<p class="page-lead">Each one runs in the browser with its own Integration.</p>
				<div class="flex flex-wrap gap-3" data-testid="solid-foreign">
					<EcoEmbed component={KitaCounter} props={{}} />
					<EcoEmbed component={LitCounter} props={{}} />
					<EcoEmbed component={RadiantCounterComponent} props={{ id: 'solid-radiant' }} />
					<EcoEmbed component={ReactCounter} props={{}} />
				</div>
			</section>
			<p class="page-lead">
				<a href="/solid-island/" class="text-link" data-testid={getRouteLinkTestId('/solid-island')}>
					Solid on a Kita page
				</a>{' '}
				shows the other way round.
			</p>
		</div>
	),
});
