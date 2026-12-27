import { eco } from '@ecopages/core';
import { CaseLayout } from '../layouts/case-layout';
import { SlowReport } from '../parts/slow-report';

export default eco.page({
	cache: 'dynamic',
	stream: true,
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'the page is there at once and the total follows two seconds later, in the same response. Both buttons work once the whole page has arrived, since Ecopages hydrates a page when its document ends. Refresh renders the part again.',
		}),
	},
	metadata: () => ({ title: 'A slow part', description: 'Server parts and functions' }),
	render: () => (
		<>
			<h1>A slow part</h1>
			<SlowReport ms={2000} />
		</>
	),
});
