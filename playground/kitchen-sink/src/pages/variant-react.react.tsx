/** @jsxImportSource react */
import { eco } from '@ecopages/core';
import { SharedCounter } from '@/components/variant-shared/shared-counter';

export default eco.page({
	dependencies: {
		components: [SharedCounter],
	},
	render: () => (
		<main data-testid="page-variant-react">
			<SharedCounter count={5} />
		</main>
	),
});
