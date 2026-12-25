/** @jsxImportSource @kitajs/html */
import { eco } from '@ecopages/core';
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
			<RadiantCounterComponent id={radiantId} />
			<KitaCounter />
			<LitCounter />
			<ReactCounter />
		</div>
	),
});
