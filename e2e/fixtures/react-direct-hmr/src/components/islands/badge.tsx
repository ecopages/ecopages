import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';

/** Renders as an island without children, and as static HTML around Kita children. */
export const Badge = eco.component<{ children?: ReactNode }, ReactNode>({
	render: ({ children }) => (
		<span data-testid={children ? 'static-badge' : 'island-badge'}>
			<b>Badge</b>
			{children}
		</span>
	),
});
