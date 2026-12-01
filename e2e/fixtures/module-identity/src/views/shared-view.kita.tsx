import { eco } from '@ecopages/core';

/**
 * A view that a handler file renders and a Page re-exports.
 *
 * @remarks
 * The evaluation count and instance id live on `globalThis` only as test instrumentation: they show whether the
 * handler's View Reference and the Page load one instance of this module.
 */
const instrumentation = ((globalThis as { __ecoSharedView?: { evaluations: number } }).__ecoSharedView ??= {
	evaluations: 0,
});
instrumentation.evaluations += 1;
const instanceId = crypto.randomUUID();

export default eco.page({
	cache: 'dynamic',
	render: () => (
		<pre id="shared-view">{JSON.stringify({ evaluations: instrumentation.evaluations, instanceId })}</pre>
	),
});
