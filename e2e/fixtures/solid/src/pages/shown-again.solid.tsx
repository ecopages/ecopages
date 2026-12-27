/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/solid/eco-embed';
import type { JSX } from '@solidjs/web';
import { createSignal, For, Show } from 'solid-js';
import { Badge } from '../components/badge.kita.tsx';
import { Counter } from '../components/counter.solid.tsx';
import { JsxBox } from '../components/jsx-box.eco.tsx';
import { LitBox } from '../components/lit-box.lit.tsx';
import { ReactBox } from '../components/react-box.react.tsx';

/** Equal props for every Badge, so only its children tell one from another. */
const props = { label: 'same' };

function Pair() {
	const [open, setOpen] = createSignal(true);
	return (
		<section data-testid="pair">
			<button type="button" data-testid="toggle-pair" onClick={() => setOpen(!open())}>
				Toggle
			</button>
			<EcoEmbed component={Badge} props={props}>
				<i>first</i>
			</EcoEmbed>
			<Show when={open()}>
				<EcoEmbed component={Badge} props={props}>
					<i>second</i>
				</EcoEmbed>
				<EcoEmbed component={Badge} props={props}>
					<Counter name="in-badge" />
				</EcoEmbed>
			</Show>
		</section>
	);
}

function Door() {
	const [open, setOpen] = createSignal(true);
	return (
		<section data-testid="door">
			<button type="button" data-testid="toggle-door" onClick={() => setOpen(!open())}>
				Toggle
			</button>
			<Show
				when={open()}
				fallback={
					<EcoEmbed component={Badge} props={props}>
						closed
					</EcoEmbed>
				}
			>
				<EcoEmbed component={Badge} props={props}>
					open
				</EcoEmbed>
			</Show>
		</section>
	);
}

function Owners() {
	const [open, setOpen] = createSignal(true);
	return (
		<section data-testid="owners">
			<button type="button" data-testid="toggle-owners" onClick={() => setOpen(!open())}>
				Toggle
			</button>
			<Show when={open()}>
				<EcoEmbed component={ReactBox} props={{}}>
					<i>in React</i>
				</EcoEmbed>
				<EcoEmbed component={LitBox} props={{}}>
					<i>in Lit</i>
				</EcoEmbed>
				<EcoEmbed component={JsxBox} props={{}}>
					<i>in JSX</i>
				</EcoEmbed>
			</Show>
		</section>
	);
}

function List() {
	const [items, setItems] = createSignal(['a', 'b', 'c']);
	return (
		<section>
			<button type="button" data-testid="reverse" onClick={() => setItems((current) => [...current].reverse())}>
				Reverse
			</button>
			<button type="button" data-testid="only-b" onClick={() => setItems(['b'])}>
				Only b
			</button>
			<button type="button" data-testid="all" onClick={() => setItems(['c', 'b', 'a', 'd'])}>
				All
			</button>
			<div data-testid="list">
				<For each={items()}>
					{(item) => (
						<EcoEmbed component={Badge} props={props}>
							<i>{item}</i>
						</EcoEmbed>
					)}
				</For>
			</div>
		</section>
	);
}

export default eco.page<object, JSX.Element>({
	cache: 'dynamic',
	dependencies: { components: [Badge, ReactBox, LitBox, JsxBox] },
	metadata: () => ({ title: 'Shown again', description: 'Foreign Children that differ only in their children' }),
	render: () => (
		<main>
			<Pair />
			<Door />
			<Owners />
			<List />
		</main>
	),
});
