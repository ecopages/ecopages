/** @jsxImportSource @kitajs/html */
import { eco } from '@ecopages/core';
import { Badge } from '@/components/islands/badge';

export default eco.page({
	metadata: () => ({ title: 'Kita badge', description: 'A Kita Page with a React island' }),
	render: () => (
		<main>
			<Badge />
		</main>
	),
});
