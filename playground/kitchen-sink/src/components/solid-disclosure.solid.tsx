/** @jsxImportSource @solidjs/web */
import { eco } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { createSignal } from 'solid-js';

/** Shows and hides its children, which another Integration can render. */
export const SolidDisclosure = eco.component<{ label: string; children?: JSX.Element }, JSX.Element>({
	render: (props) => {
		const [open, setOpen] = createSignal(true);

		return (
			<section class="card space-y-3" data-testid="solid-disclosure">
				<button
					type="button"
					class="text-link"
					aria-expanded={open() ? 'true' : 'false'}
					onClick={() => setOpen(!open())}
				>
					{props.label}
				</button>
				<div hidden={!open()} data-testid="solid-disclosure-content">
					{props.children}
				</div>
			</section>
		);
	},
});
