import { createElement, type ReactNode } from 'react';

let factoryCalls = 0;

/** How often the layout props factory ran in this instance of the module, the one the router imports by URL. */
export function layoutFactoryCalls(): number {
	return factoryCalls;
}

export function resetLayoutFactoryCalls(): void {
	factoryCalls = 0;
}

function Shell({ children, user }: { children?: ReactNode; user?: string }) {
	return createElement('section', null, createElement('span', { 'data-testid': 'user' }, user ?? 'guest'), children);
}

export default function PageWithLayout() {
	return createElement('div', { 'data-testid': 'page-label' }, 'with-layout');
}

PageWithLayout.config = {
	layouts: [Shell],
	layoutEntries: [
		{
			component: Shell,
			props: () => {
				factoryCalls += 1;
				return { user: 'factory' };
			},
		},
	],
};
