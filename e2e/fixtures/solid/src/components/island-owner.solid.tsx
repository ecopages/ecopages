/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';

export const SolidIslandOwner = eco.component<{ children?: JSX.Element }, JSX.Element>({
	render: (props) => {
		const [shown, setShown] = createSignal(true);
		return (
			<section data-testid="solid-owner">
				<button type="button" onClick={() => setShown(!shown())}>
					Toggle React counter
				</button>
				<Show when={shown()}>{props.children}</Show>
			</section>
		);
	},
});
