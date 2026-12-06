import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, vi } from 'vitest';

async function loadFreshMetrics() {
	vi.resetModules();
	return await import('./request-pipeline-metrics.ts');
}

describe('request-pipeline-metrics', () => {
	beforeEach(() => {
		vi.stubEnv('ECOPAGES_REQUEST_PIPELINE_METRICS', '1');
	});

	afterEach(() => {
		vi.stubEnv('ECOPAGES_REQUEST_PIPELINE_METRICS', undefined);
	});

	it('stays disabled unless explicitly enabled', async () => {
		const metrics = await loadFreshMetrics();
		const state = metrics.createRequestPipelineMetricsState();
		vi.stubEnv('ECOPAGES_REQUEST_PIPELINE_METRICS', undefined);
		metrics.recordPageModuleLoad(state, 'host-loader');
		assert.equal(metrics.isRequestPipelineMetricsEnabled(), false);
		assert.deepEqual(metrics.getRequestPipelineMetricsSnapshot(state).pageModuleLoads, 0);
	});

	it('records page module loads and those an Integration compiled', async () => {
		const metrics = await loadFreshMetrics();
		const state = metrics.createRequestPipelineMetricsState();
		metrics.recordPageModuleLoad(state, 'unified-graph');
		metrics.recordPageModuleLoad(state, 'host-loader');

		const snapshot = metrics.getRequestPipelineMetricsSnapshot(state);
		assert.equal(snapshot.pageModuleLoads, 2);
		assert.equal(snapshot.hostLoaderLoads, 1);
	});

	it('records mdx transforms and route render phases', async () => {
		const metrics = await loadFreshMetrics();
		const state = metrics.createRequestPipelineMetricsState();
		metrics.recordMdxTransform(state);
		metrics.recordMdxTransform(state);
		metrics.recordRouteRenderPhase(state, 'page-browser-graph', 12.5);

		const snapshot = metrics.getRequestPipelineMetricsSnapshot(state);
		assert.equal(snapshot.mdxTransforms, 2);
		assert.equal(snapshot.routeRenderPhases['page-browser-graph']?.count, 1);
		assert.equal(snapshot.routeRenderPhases['page-browser-graph']?.lastDurationMs, 12.5);
	});

	it('serializes metrics for response headers', async () => {
		const metrics = await loadFreshMetrics();
		const state = metrics.createRequestPipelineMetricsState();
		metrics.recordPageModuleLoad(state, 'unified-graph');
		const parsed = JSON.parse(metrics.serializeRequestPipelineMetricsHeader(state));
		assert.equal(parsed.pageModuleLoads, 1);
		assert.equal(parsed.runtime, 'node');
	});

	it('keeps counters separate for two app runtimes', async () => {
		const metrics = await loadFreshMetrics();
		const first = metrics.createRequestPipelineMetricsState();
		const second = metrics.createRequestPipelineMetricsState();
		metrics.recordPageModuleLoad(first, 'unified-graph');
		metrics.recordMdxTransform(second);

		assert.equal(metrics.getRequestPipelineMetricsSnapshot(first).pageModuleLoads, 1);
		assert.equal(metrics.getRequestPipelineMetricsSnapshot(first).mdxTransforms, 0);
		assert.equal(metrics.getRequestPipelineMetricsSnapshot(second).pageModuleLoads, 0);
		assert.equal(metrics.getRequestPipelineMetricsSnapshot(second).mdxTransforms, 1);
	});
});
