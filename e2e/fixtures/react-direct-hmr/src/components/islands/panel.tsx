import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';

/** Renders as an island without children, and as static HTML around Kita children. */
export const Panel = eco.component<{ children?: ReactNode }, ReactNode>({
	render: ({ children }) => (
		<section data-testid="panel">
			<h2>Panel</h2>
			{children}
		</section>
	),
});
