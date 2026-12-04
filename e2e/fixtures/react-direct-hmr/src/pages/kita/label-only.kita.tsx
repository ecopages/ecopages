/** @jsxImportSource @kitajs/html */
import { eco } from '@ecopages/core';
import { ISLAND_LABEL } from '@/components/islands/labeled-island';

export default eco.page({
	metadata: () => ({
		title: 'Kita label only',
		description: 'A Kita Page that prints a constant of a React island it does not render',
	}),
	render: () => (
		<main>
			<p data-testid="kita-label">{ISLAND_LABEL}</p>
		</main>
	),
});
