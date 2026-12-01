import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, it, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { copyFixtureApp } from '../../../__fixtures__/app/copy-fixture-app.ts';
import { createFixtureAppConfig } from '../../../__fixtures__/app/test-app-config.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import {
	emitProductionServerModules,
	importPagesUnifiedGraphModule,
	isPagesUnifiedGraphPage,
	shouldBuildPagesUnifiedGraph,
} from './pages-unified-graph-build.ts';

describe('production server-module graph', () => {
	let appDir: string;

	beforeEach(() => {
		appDir = copyFixtureApp();
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		if (appDir) rmSync(appDir, { recursive: true, force: true });
	});

	it('identifies configured template extensions as unified-graph eligible', async () => {
		const appConfig = await createFixtureAppConfig({ rootDir: appDir });

		assert.equal(isPagesUnifiedGraphPage(path.join(appDir, 'src/pages/index.ts'), appConfig), true);
		assert.equal(isPagesUnifiedGraphPage(path.join(appDir, 'src/pages/index.kita.tsx'), appConfig), false);
	});

	it('leaves out Pages of any Integration that compiles its own modules', async () => {
		const appConfig = await createFixtureAppConfig({ rootDir: appDir });
		const pagesDir = appConfig.absolutePaths.pagesDir;
		const withTemplates = {
			...appConfig,
			integrations: [
				...appConfig.integrations,
				{ name: 'templates', extensions: ['.tpl'], compilePageModule: () => ({ default: () => '' }) },
			],
		} as unknown as typeof appConfig;

		assert.equal(appConfig.templatesExt.includes('.html'), true);
		assert.equal(isPagesUnifiedGraphPage(path.join(pagesDir, 'about.html'), appConfig), false);
		assert.equal(isPagesUnifiedGraphPage(path.join(pagesDir, 'about.tpl'), withTemplates), false);
		assert.equal(isPagesUnifiedGraphPage(path.join(pagesDir, 'index.ts'), withTemplates), true);
	});

	it('opts out of production server-module emit only when the build flag is disabled', () => {
		vi.stubEnv('NODE_ENV', 'production');
		vi.stubEnv('ECOPAGES_UNIFIED_PAGES_GRAPH', undefined);
		assert.equal(shouldBuildPagesUnifiedGraph(), true);

		for (const disabledValue of ['0', 'false']) {
			vi.stubEnv('ECOPAGES_UNIFIED_PAGES_GRAPH', disabledValue);
			assert.equal(shouldBuildPagesUnifiedGraph(), false);
		}

		vi.stubEnv('ECOPAGES_UNIFIED_PAGES_GRAPH', '1');
		vi.stubEnv('NODE_ENV', 'development');
		assert.equal(shouldBuildPagesUnifiedGraph(), false);
	});

	it('emits a map that a later app runtime can import', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });
		const entryPath = path.join(appDir, 'src/pages/index.ts');
		const manifest = await emitProductionServerModules({
			appConfig,
			router: { templateRoutes: [{ filePath: entryPath }] },
		});

		assert.ok(manifest.modules['src/pages/index.ts']);
		assert.ok(await importPagesUnifiedGraphModule(appConfig, entryPath));

		const laterRuntime = await createFixtureAppConfig({ rootDir: appDir });
		assert.ok(await importPagesUnifiedGraphModule(laterRuntime, entryPath));
	});

	it('does not import an emitted entry whose output has been removed', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });
		const entryPath = path.join(appDir, 'src/pages/index.ts');
		const manifest = await emitProductionServerModules({
			appConfig,
			router: { templateRoutes: [{ filePath: entryPath }] },
		});
		const emitted = manifest.modules['src/pages/index.ts'];
		assert.ok(emitted);

		fileSystem.remove(path.join(manifest.outdir, emitted));
		assert.equal(await importPagesUnifiedGraphModule(appConfig, entryPath), undefined);
	});

	it('emits each ssr script a declaration lists as an entry of the same build', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });
		const pagePath = path.join(appDir, 'src/pages/with-script.ts');
		writeFileSync(path.join(appDir, 'src/pages/counter.script.ts'), `export const counter = 1;\n`);
		writeFileSync(
			pagePath,
			`export default { config: { dependencies: { scripts: [{ src: './counter.script.ts', ssr: true }] } } };\n`,
		);

		const manifest = await emitProductionServerModules({
			appConfig,
			router: { templateRoutes: [{ filePath: pagePath }] },
		});

		assert.ok(manifest.modules['src/pages/counter.script.ts']);
		assert.ok(fileSystem.exists(path.join(manifest.outdir, manifest.modules['src/pages/counter.script.ts'])));
	});

	/**
	 * Builds the server graph of an app whose handler imports `src/views/card.ts`, a view of the fixture's `.ts`
	 * Integration, and counts the graph builds. With `shared`, the handler and a Page reach it through a barrel.
	 */
	async function buildCardGraph(shared: boolean) {
		vi.stubEnv('NODE_ENV', 'production');
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });
		mkdirSync(path.join(appDir, 'src/views'), { recursive: true });
		mkdirSync(path.join(appDir, 'src/components'), { recursive: true });
		writeFileSync(path.join(appDir, 'src/views/card.ts'), 'export default function Card() { return "card"; }\n');
		writeFileSync(
			path.join(appDir, 'src/components/barrel.ts'),
			"export { default as Card } from '../views/card.ts';\n",
		);
		writeFileSync(
			path.join(appDir, 'src/handler.ts'),
			shared
				? "import { Card } from './components/barrel.ts';\nexport const card = Card;\n"
				: "import Card from './views/card.ts';\nexport const card = Card;\n",
		);
		writeFileSync(path.join(appDir, 'graph-app.ts'), "export { card } from './src/handler.ts';\n");
		const pagePath = path.join(appDir, 'src/pages/card-page.ts');
		writeFileSync(
			pagePath,
			shared
				? "import { Card } from '../components/barrel.ts';\nexport default Card;\n"
				: 'export default function CardPage() { return "page"; }\n',
		);
		const queue = requireAppRuntime(appConfig).buildQueue;
		const build = vi.spyOn(queue, 'build');

		const manifest = await emitProductionServerModules({
			appConfig,
			router: { templateRoutes: [{ filePath: pagePath }] },
			serverEntry: { entryPath: path.join(appDir, 'graph-app.ts') },
		});

		const graphBuilds = build.mock.calls.filter(([options]) => options.serverGraph !== undefined).length;
		const barrel = readdirSync(manifest.outdir).find((name) => name.startsWith('src-components-barrel-'));
		return { graphBuilds, manifest, barrel };
	}

	it('runs exactly one graph build when no route reaches a module of the server entry graph', async () => {
		const { graphBuilds, manifest } = await buildCardGraph(false);

		assert.equal(graphBuilds, 1);
		assert.deepEqual(manifest.views, ['src/views/card.ts']);
	});

	it('runs exactly two graph builds when a route reaches one, and publishes only the second', async () => {
		const { graphBuilds, manifest, barrel } = await buildCardGraph(true);

		assert.equal(graphBuilds, 2);
		assert.ok(barrel);
		const barrelSource = fileSystem.readFileSync(path.join(manifest.outdir, barrel)).toString();
		assert.match(barrelSource, /from "\.\/src-views-card-[^"]+\.mjs"/u);
		assert.doesNotMatch(
			readdirSync(manifest.outdir)
				.filter((name) => name.endsWith('.mjs'))
				.map((name) => fileSystem.readFileSync(path.join(manifest.outdir, name)).toString())
				.join('\n'),
			/createViewReference\("src\/views\/card\.ts"/u,
		);
		assert.deepEqual(manifest.views, ['src/views/card.ts']);
	});

	it('emits distinct modules for HTML Pages whose sanitized names would collide', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const appConfig = await createFixtureAppConfig({ rootDir: appDir, globalScriptResolution: 'browser-build' });
		const hyphenPage = path.join(appDir, 'src/pages/foo-bar.html');
		const nestedPage = path.join(appDir, 'src/pages/foo/bar.html');
		mkdirSync(path.dirname(nestedPage), { recursive: true });
		writeFileSync(hyphenPage, '<main>hyphen-page</main>');
		writeFileSync(nestedPage, '<main>nested-page</main>');

		const manifest = await emitProductionServerModules({
			appConfig,
			router: { templateRoutes: [{ filePath: hyphenPage }, { filePath: nestedPage }] },
		});

		const hyphenOutput = manifest.modules['src/pages/foo-bar.html'];
		const nestedOutput = manifest.modules['src/pages/foo/bar.html'];
		assert.ok(hyphenOutput);
		assert.ok(nestedOutput);
		assert.notEqual(hyphenOutput, nestedOutput);
		assert.notEqual(
			fileSystem.readFileSync(path.join(manifest.outdir, hyphenOutput)).toString(),
			fileSystem.readFileSync(path.join(manifest.outdir, nestedOutput)).toString(),
		);
	});
});
