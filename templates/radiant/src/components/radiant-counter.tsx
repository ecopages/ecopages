import { eco } from '@ecopages/core';
import { RuiButton } from '@ecopages/radiant-ui/button';
import type { RadiantCounterProps } from './radiant-counter.script';
import './radiant-counter.css';

export const RadiantCounter = eco.component({
	dependencies: {
		scripts: [
			{ src: './radiant-counter.script.ts', ssr: true, lazy: { 'on:interaction': 'mouseenter,focusin,click' } },
		],
	},
	render: ({ count = 0 }: RadiantCounterProps) => (
		<radiant-counter attr:count={count}>
			<RuiButton type="button" variant="ghost" size="sm" data-ref="decrement" aria-label="Decrement">
				-
			</RuiButton>
			<span data-ref="count">{count}</span>
			<RuiButton type="button" variant="ghost" size="sm" data-ref="increment" aria-label="Increment">
				+
			</RuiButton>
		</radiant-counter>
	),
});
