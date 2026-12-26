import { eco } from '@ecopages/core';
import { LateParts } from '../controls/late-parts';
import { CaseLayout } from '../layouts/case-layout';

export default eco.page({
	cache: 'dynamic',
	stream: true,
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'components inside the server components answer late. The page hydrates and every button works.',
		}),
	},
	metadata: () => ({ title: 'Late lines, streamed', description: 'Server parts and functions' }),
	render: () => <LateParts />,
});
