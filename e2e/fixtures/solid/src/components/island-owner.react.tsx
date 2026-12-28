/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/react/eco-embed';
import { useLayoutEffect, useRef, useState } from 'react';
import { CounterIsland } from './counter.solid.tsx';

export const ReactIslandOwner = eco.component({
	render: () => {
		const [shown, setShown] = useState(true);
		const slot = useRef<HTMLDivElement>(null);
		const host = useRef<Element | null>(null);
		useLayoutEffect(() => {
			const boundary = slot.current?.firstElementChild;
			if (!boundary) return;
			host.current ??= boundary.firstElementChild;
			if (shown && host.current) boundary.append(host.current);
			else host.current?.remove();
		}, [shown]);

		return (
			<section data-testid="react-owner">
				<button type="button" onClick={() => setShown(!shown)}>
					Toggle Solid counter
				</button>
				<div ref={slot}>
					<EcoEmbed component={CounterIsland} props={{ name: 'nested-solid' }} />
				</div>
			</section>
		);
	},
});
