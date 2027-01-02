import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emitProductionServerModules } from '../build/cache/pages-unified-graph-build.ts';
import { finalizeEcoPagesConfig } from '../config/assembly/finalize-config.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { PageRendererResolver } from '../route-renderer/route-renderer.ts';
import { prebuildProductionPageBrowserGraphs } from '../static-site-generator/production-page-browser-graph-prebuild.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import { loadHtmlPageModule } from './html-page-build.ts';
import { getPrebuiltHtmlPageModuleScriptUrls } from './html-page-module-script-state.ts';
import { collectHtmlPageModuleScriptBuildInputs } from './html-page-module-scripts.ts';

describe('the HTML files a module script build covers', () => {
	let base: string;
	let rootDir: string;
	const write = (file: string, source: string) => {
		mkdirSync(path.dirname(path.join(rootDir, file)), { recursive: true });
		writeFileSync(path.join(rootDir, file), source);
		return path.join(rootDir, file);
	};
	const configure = (root: string) =>
		finalizeEcoPagesConfig({ rootDir: root }, { globalScriptResolution: 'browser-build' });
	const prebuild = (appConfig: EcoPagesAppConfig) =>
		prebuildProductionPageBrowserGraphs(appConfig, [], {} as PageRendererResolver);

	beforeEach(() => {
		base = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-html-input-'))));
		rootDir = path.join(base, 'app');
		mkdirSync(rootDir);
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		rmSync(base, { recursive: true, force: true });
	});

	/** Returns a link to the app root, beside it. */
	const linkRoot = () => {
		const linked = path.join(base, 'linked');
		symlinkSync(rootDir, linked, 'dir');
		return linked;
	};

	it.each(['its real path', 'a link'])(
		'takes the views from the server modules in a process that compiled none, with the root named by %s',
		async (spelling) => {
			vi.stubEnv('NODE_ENV', 'production');
			write('src/views/notes.ts', 'console.log(1);');
			write('src/views/notes.html', '<script type="module" src="./notes.ts"></script>');
			write('graph-app.ts', "import Notes from './src/views/notes.html';\nexport const app = Notes;\n");
			const root = spelling === 'a link' ? linkRoot() : rootDir;
			await emitProductionServerModules({
				appConfig: await configure(root),
				router: { templateRoutes: [] },
				serverEntry: { entryPath: path.join(root, 'graph-app.ts') },
			});
			const appConfig = await configure(root);

			await prebuild(appConfig);

			expect([...(await getPrebuiltHtmlPageModuleScriptUrls(appConfig)).keys()]).toEqual(['src/views/notes.ts']);
		},
	);

	it('fails the browser build when there are no server modules to read', async () => {
		vi.stubEnv('NODE_ENV', 'production');

		await expect(prebuild(await configure(rootDir))).rejects.toThrow('No production server-modules map');
	});

	it('fails the browser build on a map that names a package file this process has not compiled', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const appConfig = await configure(rootDir);
		requireAppRuntime(appConfig).productionServerModules = {
			outdir: path.join(rootDir, 'dist/server'),
			modules: { 'package:@acme/ui@1.0.0/post.html': 'post-html.json' },
		};

		await expect(prebuild(appConfig)).rejects.toThrow('The browser build takes the map of its own build');
	});

	it('lists once a Page compiled by its real path under a linked root', async () => {
		const page = write('src/pages/index.html', '<script type="module" src="./counter.ts"></script>');
		write('src/pages/counter.ts', 'console.log(1);');
		const linked = linkRoot();
		const appConfig = await configure(linked);

		loadHtmlPageModule(appConfig, page);
		const { compiledFiles } = requireAppRuntime(appConfig).htmlPageModuleScripts;
		const inputs = collectHtmlPageModuleScriptBuildInputs(appConfig, compiledFiles);

		expect([...compiledFiles]).toEqual([path.join(linked, 'src/pages/index.html')]);

		expect(inputs.htmlFiles).toEqual([path.join(linked, 'src/pages/index.html')]);
		expect(inputs.scripts).toEqual([path.join(linked, 'src/pages/counter.ts')]);
	});

	it('lists once a view reached through a linked folder', async () => {
		const view = write('src/views/notes.html', '<script type="module" src="./notes.ts"></script>');
		write('src/views/notes.ts', 'console.log(1);');
		symlinkSync(path.join(rootDir, 'src/views'), path.join(rootDir, 'src/alias'), 'dir');
		const appConfig = await configure(rootDir);

		const inputs = collectHtmlPageModuleScriptBuildInputs(appConfig, [
			view,
			path.join(rootDir, 'src/alias/notes.html'),
		]);

		expect(inputs.htmlFiles).toHaveLength(1);
		expect(inputs.scripts).toHaveLength(1);
	});
});
