import { eco } from '@ecopages/core';
import { PartBoundary } from '../controls/part-boundary';
import { CaseLayout } from '../layouts/case-layout';
import { BrokenRefresh } from '../parts/broken-refresh';

export default eco.page({
	cache: 'dynamic',
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'click Refresh. A component inside the server component fails, the boundary around it says so, and the rest of the page still works.',
		}),
	},
	metadata: () => ({ title: 'A failed refresh', description: 'Server parts and functions' }),
	render: () => (
		<>
			<h1>A failed refresh</h1>
			<PartBoundary>
				<BrokenRefresh />
			</PartBoundary>
		</>
	),
});
