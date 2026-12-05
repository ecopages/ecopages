import path from 'node:path';
import { bench, group } from 'mitata';
import { requireBuildQueue } from '../../../packages/core/src/build/runtime/build-queue';
import { getServerBundleOutputPaths } from '../../../packages/core/src/build/server-bundle-deploy-manifest';
import { SERVER_BUNDLE_FILENAME } from '../../../packages/core/src/utils/resolve-entry-file';
import { KITCHEN_SINK_PATHS } from './lib/kitchen-sink-fixture';
import {
	resetBenchBuildState,
	loadKitchenSinkProductionConfig,
	loadStaticBuildBenchConfig,
	runBuildStatic,
	runStaticSiteGeneration,
} from './lib/static-build-fixture';
import { resetRolldownBuildInvocationCounts } from '../../../packages/core/src/build/rolldown/rolldown-build-invocation-metrics';
import { withBenchEnv } from './lib/bench-env';

const SERVER_ENTRY = path.join(KITCHEN_SINK_PATHS.root, 'app.ts');

async function bundleServerEntryCold(appConfig: Awaited<ReturnType<typeof loadStaticBuildBenchConfig>>): Promise<void> {
	const { serverOutdir } = getServerBundleOutputPaths(appConfig);

	await requireBuildQueue(appConfig).build({
		environment: 'server',
		entrypoints: [SERVER_ENTRY],
		outdir: serverOutdir,
		naming: SERVER_BUNDLE_FILENAME,
		target: 'node',
		format: 'esm',
		sourcemap: 'hidden',
		externalPackages: true,
		root: appConfig.rootDir,
	});
}

export function registerStaticBuildBench(): void {
	group('static-build-bench', () => {
		bench('kitchen-sink server entry bundle cold (app.ts)', async () => {
			await bundleServerEntryCold(await loadStaticBuildBenchConfig());
		});

		bench('kitchen-sink buildStatic cold unified graph (default on, metrics)', async () => {
			await withBenchEnv({ rolldownBuildMetrics: true }, async () => {
				const config = await loadStaticBuildBenchConfig({ fresh: true });
				resetBenchBuildState();
				resetRolldownBuildInvocationCounts();
				await runBuildStatic(config, { force: true });
			});
		});

		bench('kitchen-sink StaticSiteGenerator.run cold unified graph (default on)', async () => {
			await withBenchEnv({ rolldownBuildMetrics: true }, async () => {
				const config = await loadStaticBuildBenchConfig({ fresh: true });
				resetBenchBuildState();
				resetRolldownBuildInvocationCounts();
				await runStaticSiteGeneration(config, { force: true });
			});
		});

		bench('kitchen-sink buildStatic cold (full app, isolated dist)', async () => {
			const config = await loadStaticBuildBenchConfig({ fresh: true });
			resetBenchBuildState();
			await runBuildStatic(config, { force: true });
		});
	});

	if (process.env.ECOPAGES_BENCH_PRODUCTION_DIST === '1') {
		group('static-build-bench production dist', () => {
			bench('kitchen-sink buildStatic cold (full app, production dist/)', async () => {
				const config = await loadKitchenSinkProductionConfig({ fresh: true });
				resetBenchBuildState();
				await runBuildStatic(config, { force: true });
			});
		});
	}
}
