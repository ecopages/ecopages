/** @jsxImportSource @kitajs/html */
import { eco } from '@ecopages/core';
import { Badge } from '@/components/islands/badge';

export default eco.page({
	metadata: () => ({
		title: 'Badge view',
		description: 'A Kita view a handler renders, with React as an island and as static HTML',
	}),
	render: () => (
		<main>
			<Badge />
			<Badge>
				<i data-testid="view-child">view child</i>
			</Badge>
		</main>
	),
});
