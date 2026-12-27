/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/solid/eco-embed';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';
import { Badge } from '../components/badge.kita.tsx';
import { Counter } from '../components/counter.solid.tsx';
import { JsxCounter } from '../components/jsx-counter.eco.tsx';
import { Late } from '../components/late.solid.tsx';
import { LitCounter } from '../components/lit-counter.lit.tsx';
import { ReactCounter } from '../components/react-counter.react.tsx';

function Toggled() {
	const [open, setOpen] = createSignal(true);
	return (
		<div>
			<button type="button" data-testid="toggle" onClick={() => setOpen(!open())}>
				Toggle
			</button>
			<Show when={open()}>
				<EcoEmbed component={LitCounter} props={{ name: 'lit-toggled' }} />
			</Show>
		</div>
	);
}

export default eco.page<object, JSX.Element>({
	cache: 'dynamic',
	stream: true,
	dependencies: { components: [Badge, ReactCounter, LitCounter, JsxCounter] },
	metadata: () => ({ title: 'Mixed', description: 'Mixed' }),
	render: (props) => (
		<main>
			<EcoEmbed component={Badge} props={{ label: 'shell' }}>
				<i data-testid="badge-child">from Solid</i>
			</EcoEmbed>
			<Counter name="after-badge" />
			<EcoEmbed component={ReactCounter} props={{ name: 'react-in-solid' }} />
			<EcoEmbed component={LitCounter} props={{ name: 'lit-in-solid' }} />
			<EcoEmbed component={JsxCounter} props={{ name: 'jsx-in-solid' }} />
			<Toggled />
			<Late name="mixed" gate={props.query?.gate}>
				<EcoEmbed component={Badge} props={{ label: 'late' }} />
				<EcoEmbed component={ReactCounter} props={{ name: 'react-late' }} />
				<Counter name="late-counter" />
			</Late>
		</main>
	),
});
