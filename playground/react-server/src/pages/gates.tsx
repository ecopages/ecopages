import { eco } from '@ecopages/core';
import { GateButtons } from '../controls/gate-buttons';
import { CaseLayout } from '../layouts/case-layout';

export default eco.page({
	cache: 'dynamic',
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'each button makes a call the server must refuse: 404, 401, 403, 400, 413, 500, and 504 after three seconds. The 500 must not show the text of the error.',
		}),
	},
	metadata: () => ({ title: 'The gates', description: 'Server parts and functions' }),
	render: () => (
		<>
			<h1>The gates</h1>
			<GateButtons />
		</>
	),
});
