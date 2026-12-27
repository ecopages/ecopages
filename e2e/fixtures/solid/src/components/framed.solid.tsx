/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/solid/eco-embed';
import type { JSX } from '@solidjs/web';
import { Counter } from './counter.solid.tsx';
import { ReactFrame } from './react-frame.react.tsx';

/** Reads React modules the Pages that show it do not import themselves. */
export const Framed = eco.component<object, JSX.Element>({
	dependencies: { components: [ReactFrame] },
	render: () => (
		<article>
			<EcoEmbed component={ReactFrame} props={{}}>
				<i>framed</i>
			</EcoEmbed>
			<Counter name="framed-counter" />
		</article>
	),
});
