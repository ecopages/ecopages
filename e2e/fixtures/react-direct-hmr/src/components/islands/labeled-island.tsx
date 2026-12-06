import { eco } from '@ecopages/core';
import { useState, type ReactNode } from 'react';

export const ISLAND_LABEL = 'Votes';

export const LabeledIsland = eco.component<{}, ReactNode>({
	render: () => {
		const [votes, setVotes] = useState(0);
		return (
			<button type="button" data-testid="labeled-island" onClick={() => setVotes(votes + 1)}>
				{ISLAND_LABEL} {votes}
			</button>
		);
	},
});
