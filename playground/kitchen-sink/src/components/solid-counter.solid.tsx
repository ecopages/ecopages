/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';

export const SolidCounter = eco.component<{ start?: number }, JSX.Element>({
	dependencies: {
		stylesheets: ['./integration-counter.css', './solid-counter.css'],
	},
	render: (props) => {
		const [count, setCount] = createSignal(() => props.start ?? 0);

		return (
			<div class="integration-counter" data-solid-counter data-counter-kind="solid">
				<button
					class="integration-counter__button"
					type="button"
					data-solid-inc
					onClick={() => setCount((value) => value + 1)}
				>
					+
				</button>
				<span class="integration-counter__value" data-solid-value>
					{count()}
				</span>
			</div>
		);
	},
});
