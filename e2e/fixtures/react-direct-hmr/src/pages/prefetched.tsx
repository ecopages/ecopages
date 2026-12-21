import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Clicker } from '@/components/clicker';

/** A Page no spec opens in a browser, so the server renders it and no browser ever loads its module. */
export default eco.page<{}, ReactNode>({
	metadata: () => ({ title: 'Prefetched', description: 'A React Page requested as a prefetch requests it' }),
	render: () => (
		<main data-testid="prefetched-page">
			<h1>Prefetched</h1>
			<Clicker />
		</main>
	),
});
