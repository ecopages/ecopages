import { eco } from '@ecopages/core';
import { useRefresh } from '@ecopages/react-server/client';
import { useState, type ReactNode } from 'react';

function Button() {
	const { refresh, pending } = useRefresh();
	const [problem, setProblem] = useState('');
	return (
		<>
			<button
				type="button"
				data-testid="refresh"
				disabled={pending}
				onClick={() => refresh().catch((error: unknown) => setProblem(String(error)))}
			>
				{pending ? 'Refreshing' : 'Refresh'}
			</button>
			<output data-testid="refresh-problem">{problem}</output>
		</>
	);
}

export const RefreshButton = eco.component<object, ReactNode>({ island: true, render: () => <Button /> });
