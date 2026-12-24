/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';

/**
 * A counter labelled through `useId`.
 *
 * @remarks
 * `data-browser-id` shows the id React generated in the browser: React keeps a server attribute that differs without
 * a warning in production, so `id` alone cannot show a mismatch.
 */
export const Island = eco.component<{ name: string }, ReactNode>({
	dependencies: { stylesheets: ['./island.css'] },
	render: ({ name }) => {
		const id = useId();
		const label = useRef<HTMLElement>(null);
		const [count, setCount] = useState(0);
		useEffect(() => label.current?.setAttribute('data-browser-id', id), [id]);
		return (
			<div className="island">
				<b id={id} data-label={name} ref={label}>
					{name}
				</b>
				<button type="button" aria-labelledby={id} data-testid={name} onClick={() => setCount(count + 1)}>
					{count}
				</button>
			</div>
		);
	},
});
