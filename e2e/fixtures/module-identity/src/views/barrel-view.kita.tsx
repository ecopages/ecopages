import { eco } from '@ecopages/core';

/**
 * A view that a barrel re-exports, which a handler and a Page both import.
 *
 * @remarks
 * The evaluation count and instance id live on `globalThis` only as test instrumentation: they show whether the
 * handler and the Page share one instance of this module through the barrel.
 */
const instrumentation = ((globalThis as { __ecoBarrelView?: { evaluations: number } }).__ecoBarrelView ??= {
	evaluations: 0,
});
instrumentation.evaluations += 1;
const instanceId = crypto.randomUUID();

export default eco.page({
	cache: 'dynamic',
	render: () => (
		<pre id="barrel-view">{JSON.stringify({ evaluations: instrumentation.evaluations, instanceId })}</pre>
	),
});
