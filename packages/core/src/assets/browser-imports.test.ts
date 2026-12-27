import { path } from '@ecopages/file-system/path';
import { describe, expect, it, vi } from 'vitest';
import { createPartialAppConfig } from '../__fixtures__/runtime/source-keys-runtime.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import { resolveBrowserImport, toBrowserImportKey } from './browser-imports.ts';

const root = path.resolve('/app');
const importer = path.join(root, 'src/pages/home.tsx');

describe('browser imports', () => {
	it('names an import by the source key of its importer, without its query', () => {
		const app = createPartialAppConfig(root);

		expect(toBrowserImportKey(app, `${importer}?eco-variant=solid`, './panel.tsx')).toBe(
			'src/pages/home.tsx?import=./panel.tsx',
		);
	});

	it('answers at once from the record of the production build', () => {
		const app = createPartialAppConfig(root);
		const recorded = { url: '/assets/panel.js', imports: ['/assets/shared.js'] };
		const key = toBrowserImportKey(app, importer, './panel.tsx');
		requireAppRuntime(app).processedAssets.recordBrowserImport(key, recorded);

		expect(resolveBrowserImport(app, key)).toBe(recorded);
	});

	it('names the import and its importer when the build recorded none', () => {
		const app = createPartialAppConfig(root);

		expect(() => resolveBrowserImport(app, toBrowserImportKey(app, importer, './panel.tsx'))).toThrow(
			/\.\/panel\.tsx, which src\/pages\/home\.tsx imports/,
		);
	});

	it('names an id that is no key of an import', () => {
		expect(() => resolveBrowserImport(createPartialAppConfig(root), 'chart')).toThrow(/"chart" names no import/);
	});

	it('takes the URL the importer is served with from the dev server', async () => {
		const resolveModuleUrl = vi.fn(async () => '/assets/_hmr/panel.js?v=1');
		const app = createPartialAppConfig(
			root,
			{},
			{ build: { hmr: { isEnabled: () => true, resolveModuleUrl } } as never },
		);

		const resolved = await resolveBrowserImport(app, toBrowserImportKey(app, importer, './panel.tsx'));

		expect(resolved).toEqual({ url: '/assets/_hmr/panel.js?v=1', imports: [] });
		expect(resolveModuleUrl).toHaveBeenCalledWith('./panel.tsx', importer);
	});
});
