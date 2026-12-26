import { eco } from '@ecopages/core';
import { Badge } from 'playground-react-server-kit/badge';
import { CaseLayout } from '../layouts/case-layout';
import { KitBox } from '../parts/kit-box';

export default eco.page({
	layout: {
		component: CaseLayout,
		props: () => ({
			look: 'every kit component has its own colour, from the CSS its package imports, and the button switches between "off" and "on".',
		}),
	},
	metadata: () => ({ title: 'Package CSS', description: 'A package that imports its own CSS' }),
	render: () => (
		<>
			<h1>Package CSS</h1>
			<Badge />
			<KitBox />
		</>
	),
});
