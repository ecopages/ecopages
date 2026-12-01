import { eco } from '@ecopages/core';
import { countEvaluations, recordEvaluation } from '../lib/instrumentation.server';

/**
 * A view that a barrel re-exports, which a handler and a Page both import.
 *
 * @remarks
 * The evaluation count and instance id are test instrumentation: they show whether the handler and the Page share one instance of this module through the barrel.
 */
recordEvaluation('barrel-view');
const instanceId = crypto.randomUUID();

export default eco.page({
	cache: 'dynamic',
	render: () => (
		<pre id="barrel-view">{JSON.stringify({ evaluations: countEvaluations('barrel-view'), instanceId })}</pre>
	),
});
