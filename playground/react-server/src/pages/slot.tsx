import { eco } from '@ecopages/core';
import { CaseLayout } from '../layouts/case-layout';
import { Counter } from '../controls/counter';
import { Frame } from '../parts/frame';

export default eco.page({
	cache: 'dynamic',
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'the frame is server code and the button in it belongs to the page, which passed it as children.',
		}),
	},
	metadata: () => ({ title: 'A page inside a part', description: 'Server parts and functions' }),
	render: () => (
		<>
			<h1>A page inside a part</h1>
			<Frame title="Rendered on the server">
				<Counter testId="slot-counter" />
			</Frame>
		</>
	),
});
