/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import { Suspense, use, type ReactNode } from 'react';
import { BaseLayout } from '../layouts/base.layout.stream.ts';
import { waitFor } from '../lib/gates.ts';

function Ready({ after, children }: { after: Promise<void>; children: ReactNode }) {
	use(after);
	return children;
}

/** A React Page that does not hydrate, in a Layout of another Integration. */
export default eco.page<object, ReactNode>({
	layout: BaseLayout,
	cache: 'dynamic',
	stream: true,
	metadata: () => ({ title: 'React', description: 'React' }),
	render: ({ query }) => (
		<Suspense fallback={<p data-testid="react-fallback">Loading</p>}>
			<Ready after={waitFor(query?.gate, 'react')}>
				<p data-testid="react-content">React content</p>
			</Ready>
		</Suspense>
	),
});
