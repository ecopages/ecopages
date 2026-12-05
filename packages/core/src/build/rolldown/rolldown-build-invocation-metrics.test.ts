import assert from 'node:assert/strict';
import { afterEach, describe, it, vi } from 'vitest';
import {
	getTotalRolldownBuildInvocations,
	isRolldownBuildMetricsEnabled,
	recordRolldownBuildInvocation,
	resetRolldownBuildInvocationCounts,
} from './rolldown-build-invocation-metrics.ts';

describe('rolldown-build-invocation-metrics', () => {
	afterEach(() => {
		resetRolldownBuildInvocationCounts();
	});

	it('records invocations when metrics are enabled', () => {
		vi.stubEnv('ECOPAGES_ROLLDOWN_BUILD_METRICS', '1');
		assert.equal(isRolldownBuildMetricsEnabled(), true);

		recordRolldownBuildInvocation();
		recordRolldownBuildInvocation();

		assert.equal(getTotalRolldownBuildInvocations(), 2);
	});

	it('does not record invocations when metrics are disabled', () => {
		Reflect.deleteProperty(process.env, 'ECOPAGES_ROLLDOWN_BUILD_METRICS');
		Reflect.deleteProperty(process.env, 'ECOPAGES_LOGGER_DEBUG');

		recordRolldownBuildInvocation();
		assert.equal(getTotalRolldownBuildInvocations(), 0);
	});
});
