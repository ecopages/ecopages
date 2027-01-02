/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import { useEffect, useState, type ReactNode } from 'react';

/**
 * Links that work before the island does.
 *
 * @remarks
 * They are not prefetched, so each request for their page is a visit, which the test counts.
 */
export const LinkIsland = eco.component<{ name: string }, ReactNode>({
	island: { 'on:interaction': 'mouseenter,focusin' },
	render: ({ name }) => {
		const [mounts, setMounts] = useState(0);
		useEffect(() => setMounts((value) => value + 1), []);
		return (
			<nav data-testid={name} data-mounts={mounts}>
				<a href="/late-links/?again" data-eco-no-prefetch>
					again
				</a>
				<a href="/ids-next/" data-eco-no-prefetch>
					away
				</a>
			</nav>
		);
	},
});
