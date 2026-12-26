import { eco } from '@ecopages/core';
import { RenameForm } from '../controls/rename-form';
import { CaseLayout } from '../layouts/case-layout';

export default eco.page({
	cache: 'dynamic',
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'Rename answers 401 until you sign in, 403 to Ben and data to Ana. Open the Server part page afterwards: the new name is there, and the marker shows the same database connection.',
		}),
	},
	metadata: () => ({ title: 'A server function', description: 'Server parts and functions' }),
	render: () => (
		<>
			<h1>A server function</h1>
			<RenameForm />
		</>
	),
});
