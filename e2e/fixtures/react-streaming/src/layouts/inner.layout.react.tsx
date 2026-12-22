/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import type { ReactNode } from 'react';
import { GeneratedId } from '../components/generated-id.react.tsx';
import { KitaBadge } from '../components/kita-badge.kita.tsx';

export const InnerLayout = eco.layout<ReactNode>({
	dependencies: { components: [KitaBadge] },
	render: ({ children }) => (
		<main>
			{children}
			<GeneratedId name="inner" />
			<KitaBadge label="inner" />
		</main>
	),
});
