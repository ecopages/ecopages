import { eco } from '@ecopages/core';
import { CaseLayout } from '../layouts/case-layout';
import { LiveStock } from '../parts/live-stock';

export default eco.page({
	cache: 'dynamic',
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'click the in-part button, then Refresh. The number left goes down, since the server rendered the part again, and the button keeps its count.',
		}),
	},
	metadata: () => ({ title: 'A client component in a server part', description: 'Server parts and functions' }),
	render: () => (
		<>
			<h1>A client component in a server part</h1>
			<p>
				A component declared with <code>island: true</code> renders on the server, and then runs in the browser:
				view the page source, and the button is already there. It is not "client only".
			</p>
			<LiveStock productId="1" />
		</>
	),
});
