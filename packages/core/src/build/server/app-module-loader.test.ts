import fs from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTempRoot } from '../../adapters/shared/hmr/hmr-manager.test-helpers.ts';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { attachDevServerGraph } from './dev-server-graph.test-helpers.ts';

async function createApp() {
	const rootDir = createTempRoot('ecopages-app-module-loader');
	const page = path.join(rootDir, 'src/pages/index.api.ts');
	fs.mkdirSync(path.dirname(page), { recursive: true });
	fs.writeFileSync(page, `export const answer = 42;\n`);
	const appConfig = await finalizeEcoPagesConfig({ rootDir });
	return { appConfig, page, loader: requireAppRuntime(appConfig).moduleLoader };
}

describe('AppModuleLoader', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	it('imports a server module from the dev server graph', async () => {
		const { appConfig, page, loader } = await createApp();
		await attachDevServerGraph(appConfig);

		await expect(loader.importModule<{ answer: number }>(page)).resolves.toMatchObject({ answer: 42 });
	});

	it('fails a server module in development outside the dev server graph, naming ecopages dev', async () => {
		const { page, loader } = await createApp();

		await expect(loader.importModule(page)).rejects.toThrow(
			'src/pages/index.api.ts can only load from a server graph: run the app with ecopages dev, or with ecopages build, then ecopages start.',
		);
	});

	it('fails a server module in production that no ecopages build emitted, naming ecopages build', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const { page, loader } = await createApp();

		await expect(loader.importModule(page)).rejects.toThrow(
			'No compiled server module for src/pages/index.api.ts. Run `ecopages build`.',
		);
	});
});
