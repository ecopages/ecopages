import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * @remarks
 * Loads the strategy with the Windows flavor of `@ecopages/file-system/path`, so paths with Windows separators are
 * checked on any OS.
 */
describe('JsHmrStrategy with Windows paths', () => {
	afterEach(() => {
		vi.doUnmock('@ecopages/file-system/path');
		vi.resetModules();
	});

	it('tells which Page its update reaches, whichever separators the paths have', async () => {
		vi.resetModules();
		vi.doMock('@ecopages/file-system/path', async (importOriginal) => {
			const actual = await importOriginal<typeof import('@ecopages/file-system/path')>();
			return { ...actual, path: actual.createPath('win32') };
		});
		const { JsHmrStrategy } = await import('./js-hmr-strategy.ts');
		const { BuildInputDependencyIndex } = await import('../../build/cache/build-input-dependency-index.ts');
		const index = new BuildInputDependencyIndex();
		index.register({ consumer: 'entrypoint', key: 'C:\\app\\src\\pages\\index.tsx' }, [
			'C:\\app\\src\\pages\\index.tsx',
			'C:\\app\\src\\lib\\text.ts',
		]);
		const strategy = new JsHmrStrategy({
			getWatchedFiles: () => new Map([['C:/app/src/pages/index.tsx', '/assets/pages/index.js']]),
			getRegisteredEntrypoints: () => new Map(),
			getEntrypointDependencyGraph: () => ({
				getDependencyEntrypoints: (filePath) => new Set(index.resolveKeys('entrypoint', filePath)),
			}),
			getSrcDir: () => 'C:/app/src',
			getTemplateExtensions: () => ['.tsx'],
			isStylesheet: () => false,
		});

		for (const file of ['C:\\app\\src\\lib\\text.ts', 'C:/app/src/lib/text.ts']) {
			expect(strategy.updatesPage(file, 'C:\\app\\src\\pages\\index.tsx')).toBe(true);
			expect(strategy.updatesPage(file, 'C:/app/src/pages/index.tsx')).toBe(true);
			expect(strategy.updatesPage(file, 'C:/app/src/pages/other.tsx')).toBe(false);
		}
	});
});
