import { eco } from '@ecopages/core';
import { useState, type ReactNode } from 'react';

export const EcoClicker = eco.component<{}, ReactNode>({
	render: () => {
		const [hits, setHits] = useState(0);
		return (
			<button type="button" data-testid="eco-clicker" onClick={() => setHits(hits + 1)}>
				Hits {hits}
			</button>
		);
	},
});
