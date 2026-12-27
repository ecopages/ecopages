import { anyone } from '@ecopages/core';
import { serverFunction } from '@ecopages/react/server';
import { FunctionCard, FunctionPanel, FunctionStepper } from '../parts/lazy/components';

export const loadLazyCards = serverFunction({
	middleware: [anyone],
	handler: () => (
		<section data-testid="lazy-function">
			<FunctionCard />
			<FunctionPanel />
			<FunctionStepper />
		</section>
	),
});
