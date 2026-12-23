/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import { createContext, type ReactNode } from 'react';
import { Counter } from '../components/counter.react.tsx';
import { GeneratedId } from '../components/generated-id.react.tsx';
import { KitaBadge } from '../components/kita-badge.kita.tsx';

export const SiteName = createContext('no layout');

export const OuterLayout = eco.layout<ReactNode>({
	dependencies: { components: [KitaBadge] },
	render: ({ children }) => (
		<SiteName.Provider value="Streaming site">
			<nav>
				<KitaBadge label="outer" />
				<GeneratedId name="outer" />
				<Counter name="outer-counter" />
			</nav>
			{children}
		</SiteName.Provider>
	),
});
