import { eco } from '@ecopages/core';
import { countEvaluations, recordEvaluation } from '../lib/instrumentation.server';

/**
 * A view that a handler file renders and a Page re-exports.
 *
 * @remarks
 * The evaluation count and instance id are test instrumentation: they show whether the handler's View Reference and the Page load one instance of this module.
 */
recordEvaluation('shared-view');
const instanceId = crypto.randomUUID();

export default eco.page({
	cache: 'dynamic',
	render: () => (
		<pre id="shared-view">{JSON.stringify({ evaluations: countEvaluations('shared-view'), instanceId })}</pre>
	),
});
