import { eco } from '@ecopages/core';
import { getComponentRenderContext } from '@ecopages/core/integration';
import { describeCore } from '../lib/core-identity.server';

export default eco.page({
	cache: 'dynamic',
	render: () => (
		<pre id="core">
			{JSON.stringify({
				...describeCore(eco, getComponentRenderContext),
				renderIntegration: getComponentRenderContext()?.currentIntegration ?? null,
			})}
		</pre>
	),
});
