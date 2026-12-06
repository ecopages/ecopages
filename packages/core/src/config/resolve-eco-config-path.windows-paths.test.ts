import { afterEach, describe, expect, test, vi } from 'vitest';
import type { EcoPagesAppConfig } from './internal-types.ts';

/**
 * @remarks
 * Loads the module with the Windows flavor of `@ecopages/file-system/path`, so the other-drive case runs on any OS.
 */
describe('recordConfigSpelling with Windows paths', () => {
	afterEach(() => {
		vi.doUnmock('@ecopages/file-system/path');
		vi.resetModules();
	});

	test('records a config path on the drive of dist/ relative to the graph, and none on another drive', async () => {
		vi.resetModules();
		vi.doMock('@ecopages/file-system/path', async (importOriginal) => {
			const actual = await importOriginal<typeof import('@ecopages/file-system/path')>();
			return { ...actual, path: actual.createPath('win32') };
		});
		const { recordConfigSpelling } = await import('./resolve-eco-config-path.ts');
		const acceptedConfigSpellings = new Set<string>();
		const appConfig = { appRuntime: { build: { acceptedConfigSpellings } } } as unknown as EcoPagesAppConfig;
		const graph = { dir: 'D:/app/dist/server', cwd: 'D:/app', sourceConfig: 'D:/app/eco.config.ts' };

		recordConfigSpelling(appConfig, 'D:\\links\\eco.config.ts', graph);
		recordConfigSpelling(appConfig, 'E:\\links\\eco.config.ts', graph);

		expect([...acceptedConfigSpellings]).toEqual(['../../../links/eco.config.ts']);
	});
});
