import { eco } from '@ecopages/core';
import { Provider } from '@ecopages/e2e-browser-identity';

export default eco.page({
	render: () => (
		<Provider>
			<a href="/identity" data-testid="identity-link">
				Counter
			</a>
		</Provider>
	),
});
