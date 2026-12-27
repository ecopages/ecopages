import { emitProductionServerModules } from '../../../../../core/src/build/cache/pages-unified-graph-build.ts';
import { requireAppRuntime } from '../../../../../core/src/utils/app-runtime.ts';
import { createConfig, useApp } from './server-graph.test-helpers.ts';
import { testServerModules } from './server-modules.test-helpers.ts';

useApp('production');

testServerModules(async (entry) => {
	const appConfig = await createConfig('browser-build');
	await emitProductionServerModules({ appConfig, router: { templateRoutes: [{ filePath: entry }] } });
	return requireAppRuntime(appConfig).moduleLoader.importModule(entry);
});
