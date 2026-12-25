/** @jsxImportSource @kitajs/html */
import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { KitaCounter } from './kita-counter.kita';
import { LitCounter } from './lit-counter.lit';
import { RadiantCounterComponent } from './radiant-counter.eco';
import { ReactCounter } from './react-counter.react';

type IntegrationCounterGroupProps = {
	testId: string;
	radiantId: string;
};

export const IntegrationCounterGroup = eco.component({
	render: ({ testId, radiantId }: IntegrationCounterGroupProps) => (
		<div class="flex flex-wrap gap-3" data-testid={testId}>
			<EcoEmbed component={RadiantCounterComponent} props={{ id: radiantId }} />
			<KitaCounter />
			<LitCounter />
			<EcoEmbed component={ReactCounter} props={{}} />
		</div>
	),
});
