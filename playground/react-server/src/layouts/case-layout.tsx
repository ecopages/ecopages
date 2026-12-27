import { eco, type LayoutProps } from '@ecopages/core';
import type { ReactNode } from 'react';
import { Counter } from '../controls/counter';

const CASES = [
	['/', 'Start'],
	['/server-part/', 'Server part'],
	['/stock/1/', 'Navigation'],
	['/server-function/', 'Server function'],
	['/gates/', 'Gates'],
	['/control/', 'Control and refresh'],
	['/own-order/', 'Own order'],
	['/new-input/', 'New input'],
	['/slow/', 'Slow part'],
	['/function-ui/', 'Function returns React'],
	['/slot/', 'Slot'],
	['/library/', 'Library'],
	['/shared-package/', 'Shared package'],
	['/package-css/', 'Package CSS'],
	['/strict-policy/', 'Strict policy'],
	['/lazy-scripts/', 'Lazy scripts'],
	['/late/', 'Late lines'],
	['/orders/old-7/', 'A moved order'],
	['/timed-out/', 'Timed out'],
	['/timed-out-streamed/', 'Timed out, streamed'],
] as const;

export type CaseLayoutProps = LayoutProps<ReactNode> & { look?: string };

export const CaseLayout = eco.layout<ReactNode, CaseLayoutProps>({
	render: ({ children, look }) => (
		<>
			<nav>
				{CASES.map(([href, label]) => (
					<a key={href} href={href}>
						{label}
					</a>
				))}
			</nav>
			<p className="look">What to look at: {look}</p>
			<p>
				The page is hydrated: <Counter />
			</p>
			<main>{children}</main>
		</>
	),
});
