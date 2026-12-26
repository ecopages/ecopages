import { eco } from '@ecopages/core';
import { CaseLayout } from '../layouts/case-layout';
import { TimedOut } from '../parts/timed-out';

export default eco.page({
	cache: 'dynamic',
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'after ten seconds the render gives up on a part of the server component. Its fallback stays and every button works.',
		}),
	},
	metadata: () => ({ title: 'Past the time limit', description: 'Server parts and functions' }),
	render: () => <TimedOut />,
});
