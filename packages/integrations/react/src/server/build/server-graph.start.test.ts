import { it } from 'vitest';
import { emitProductionServerModules } from '../../../../../core/src/build/cache/pages-unified-graph-build.ts';
import { requireAppRuntime } from '../../../../../core/src/utils/app-runtime.ts';
import { createConfig, expectPage, inApp, useApp, type View } from './server-graph.test-helpers.ts';

useApp('production');

it('renders packages, documents and islands in a server component in production', async () => {
	const appConfig = await createConfig('browser-build');
	const entry = inApp('src/view.tsx');
	await emitProductionServerModules({ appConfig, router: { templateRoutes: [{ filePath: entry }] } });
	const { View } = await requireAppRuntime(appConfig).moduleLoader.importModule<{ View: View }>(entry);
	await expectPage(View);
});
