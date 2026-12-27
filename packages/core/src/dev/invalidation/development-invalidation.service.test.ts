import { mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { requireAppRuntime, requireBuildRuntime } from '../../utils/app-runtime.ts';
import { Processor, type ProcessorAssetCapability } from '../../plugins/processor.js';
import {
	DevelopmentInvalidationService,
	getDevelopmentInvalidationService,
	type DevelopmentInvalidationPlan,
	type DevelopmentInvalidationPlanningContext,
} from './development-invalidation.service.ts';
import { PageCacheService } from '../../page-cache/page-cache-service.ts';
import { createMockIntegrationPlugin } from '../../route-renderer/orchestration/integration-renderer.test-fixtures.ts';

/** Puts a dev server graph whose edit marks the test can read on `config`'s runtime. */
function stubDevServerGraph(config: EcoPagesAppConfig) {
	const graph = { restartsOn: () => false, markDirty: vi.fn<(files: readonly string[]) => void>() };
	requireAppRuntime(config).devServerGraph = graph as never;
	return graph;
}

class StylesheetProcessor extends Processor {
	constructor() {
		super({
			name: 'css',
			watch: {
				paths: [path.resolve('/test/project/src')],
				extensions: ['.css'],
			},
			capabilities: [{ kind: 'stylesheet', extensions: ['*.css'] }],
		});
	}

	override async setup(): Promise<void> {}
}

class ImageProcessor extends Processor {
	constructor() {
		super({ name: 'image', capabilities: [{ kind: 'image', extensions: ['.jpg'] }] });
	}

	override async setup(): Promise<void> {}

	override async loadAsset(file: string) {
		return { src: file };
	}
}

class ContentCollectionProcessor extends Processor {
	constructor() {
		super({
			name: 'ecopages-content-processor',
			watch: {
				paths: [path.resolve('/test/project/src/content/docs')],
				extensions: ['mdx'],
			},
		});
	}

	override async setup(): Promise<void> {}
}

describe('DevelopmentInvalidationService', () => {
	it('keeps one service on each app runtime', async () => {
		const firstApp = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/first-app') });
		const secondApp = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/second-app') });

		const firstService = getDevelopmentInvalidationService(firstApp);

		expect(getDevelopmentInvalidationService(firstApp)).toBe(firstService);
		expect(getDevelopmentInvalidationService(secondApp)).not.toBe(firstService);
	});

	it('uses one plan row for each change category', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		appConfig.additionalWatchPaths = [path.resolve('/test/project/tailwind.config.ts')];
		appConfig.processors.set('css', new StylesheetProcessor());
		const service = new DevelopmentInvalidationService(appConfig);
		const categories: Array<{
			filePath: string;
			context?: DevelopmentInvalidationPlanningContext;
			expected: DevelopmentInvalidationPlan;
		}> = [
			{
				filePath: path.resolve('/test/project/.env.local'),
				expected: {
					category: 'runtime-restart',
					invalidateServerModules: false,
					refreshRoutes: false,
					reloadBrowser: false,
					delegateToHmr: false,
					processorHandledAsset: false,
				},
			},
			{
				filePath: path.join(appConfig.absolutePaths.publicDir, 'logo.svg'),
				expected: {
					category: 'public-asset',
					invalidateServerModules: false,
					refreshRoutes: false,
					reloadBrowser: true,
					delegateToHmr: false,
					processorHandledAsset: false,
				},
			},
			{
				filePath: path.resolve('/test/project/tailwind.config.ts'),
				expected: {
					category: 'additional-watch',
					invalidateServerModules: true,
					refreshRoutes: false,
					reloadBrowser: true,
					delegateToHmr: false,
					processorHandledAsset: false,
				},
			},
			{
				filePath: path.join(appConfig.absolutePaths.srcDir, 'styles/main.css'),
				expected: {
					category: 'processor-owned-asset',
					invalidateServerModules: false,
					refreshRoutes: false,
					reloadBrowser: false,
					delegateToHmr: false,
					processorHandledAsset: true,
				},
			},
			{
				filePath: path.join(appConfig.absolutePaths.pagesDir, 'index.tsx'),
				expected: {
					category: 'route-source',
					invalidateServerModules: true,
					refreshRoutes: true,
					reloadBrowser: false,
					delegateToHmr: true,
					processorHandledAsset: false,
				},
			},
			{
				filePath: path.join(appConfig.absolutePaths.srcDir, 'components', 'Button.tsx'),
				expected: {
					category: 'source',
					invalidateServerModules: true,
					refreshRoutes: false,
					reloadBrowser: false,
					delegateToHmr: true,
					processorHandledAsset: false,
				},
			},
			{
				filePath: '/outside/readme.md',
				expected: {
					category: 'other',
					invalidateServerModules: false,
					refreshRoutes: false,
					reloadBrowser: false,
					delegateToHmr: true,
					processorHandledAsset: false,
				},
			},
		];

		expect(categories.map(({ filePath, context }) => service.planFileChange(filePath, context))).toEqual(
			categories.map(({ expected }) => expected),
		);
	});

	it('returns restart batches without marking their files dirty', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		const service = new DevelopmentInvalidationService(appConfig);
		const invalidateServerModules = vi.spyOn(service, 'invalidateServerModules');
		const restartPath = path.resolve('/test/project/.env.local');

		const applied = await service.applyDevFileChanges({
			changed: [restartPath],
			created: [],
			deleted: [],
		});

		expect(applied.runtimeRestartPath).toBe(path.resolve(restartPath));
		expect(invalidateServerModules).not.toHaveBeenCalled();
	});

	it("restarts for an edit to a module of the server entry's graph, which the dev graph cannot swap", async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		const helper = path.resolve('/test/project/src/lib/state.server.ts');
		requireAppRuntime(appConfig).devServerGraph = {
			restartsOn: (filePath: string) => filePath === helper,
		} as never;
		const service = new DevelopmentInvalidationService(appConfig);

		expect(service.planFileChange(helper)).toMatchObject({ category: 'runtime-restart' });
		expect(service.planFileChange(path.resolve('/test/project/src/lib/label.server.ts'))).toMatchObject({
			category: 'source',
		});
	});

	it('classifies a change in a folder linked into the pages directory as a route source', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		const linkedFolder = path.resolve('/test/project/docs-elsewhere');
		requireAppRuntime(appConfig).router = {
			containsRouteSource: (filePath: string) => filePath.startsWith(`${linkedFolder}/`),
		} as never;
		const service = new DevelopmentInvalidationService(appConfig);

		expect(service.planFileChange(path.join(linkedFolder, 'added.tsx'))).toMatchObject({
			category: 'route-source',
			refreshRoutes: true,
		});
	});

	it('classifies route, include, processor-owned, and additional-watch changes explicitly', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		appConfig.additionalWatchPaths = ['**/*.config.ts'];
		appConfig.processors.set('css', new StylesheetProcessor());

		const service = new DevelopmentInvalidationService(appConfig);

		expect(service.planFileChange(path.resolve('/test/project/src/pages/index.tsx'))).toMatchObject({
			category: 'route-source',
			invalidateServerModules: true,
			refreshRoutes: true,
			delegateToHmr: true,
		});
		expect(service.planFileChange(path.resolve('/test/project/src/includes/seo.kita.tsx'))).toMatchObject({
			category: 'source',
			invalidateServerModules: true,
			reloadBrowser: false,
			delegateToHmr: true,
		});
		expect(
			service.planFileChange(path.resolve('/test/project/src/views/explicit-team-view.kita.tsx')),
		).toMatchObject({
			category: 'source',
			invalidateServerModules: true,
			reloadBrowser: false,
			delegateToHmr: true,
		});
		expect(service.planFileChange(path.resolve('/test/project/src/styles/main.css'))).toMatchObject({
			category: 'processor-owned-asset',
			invalidateServerModules: false,
			processorHandledAsset: true,
		});
		expect(service.planFileChange(path.resolve('/test/project/tailwind.config.ts'))).toMatchObject({
			category: 'additional-watch',
			reloadBrowser: true,
			invalidateServerModules: true,
		});
	});

	it('reloads when a source module is shared by server-rendered markup and an island', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		const service = new DevelopmentInvalidationService(appConfig);
		const sharedModule = path.resolve('/test/project/src/components/shared.tsx');
		const serverOnlyModule = path.resolve('/test/project/src/components/server-only.tsx');
		const inputIndex = requireBuildRuntime(appConfig).buildInputIndex;
		inputIndex.register(
			{ consumer: 'server-route-module', key: path.resolve('/test/project/src/pages/index.tsx') },
			[path.resolve('/test/project/src/pages/index.tsx'), sharedModule, serverOnlyModule],
		);
		inputIndex.register({ consumer: 'entrypoint', key: path.resolve('/test/project/src/islands/counter.tsx') }, [
			sharedModule,
		]);
		inputIndex.register({ consumer: 'entrypoint', key: path.resolve('/test/project/src/islands/standalone.tsx') }, [
			path.resolve('/test/project/src/components/island-only.tsx'),
		]);

		expect(service.planFileChange(sharedModule)).toMatchObject({
			category: 'source',
			invalidateServerModules: true,
			reloadBrowser: true,
			delegateToHmr: true,
		});
		expect(service.planFileChange(serverOnlyModule)).toMatchObject({
			category: 'source',
			invalidateServerModules: true,
			reloadBrowser: false,
		});
		expect(service.planFileChange(path.resolve('/test/project/src/components/island-only.tsx'))).toMatchObject({
			category: 'source',
			invalidateServerModules: true,
			reloadBrowser: false,
			delegateToHmr: true,
		});
	});

	describe('a source an island module and a server-only route both read', () => {
		const island = path.resolve('/test/project/src/components/counter.tsx');
		const islandPage = path.resolve('/test/project/src/pages/islands.kita.tsx');
		const staticPage = path.resolve('/test/project/src/pages/static.kita.tsx');
		const reactPage = path.resolve('/test/project/src/pages/index.tsx');
		const htmlTemplate = path.resolve('/test/project/src/includes/html.tsx');
		const kitaPage = { integrationName: 'kitajs', componentFile: islandPage };
		const staticReact = (componentFile?: string) => ({ integrationName: 'react', componentFile });
		const panel = path.resolve('/test/project/src/components/panel.tsx');

		async function createService(readers: readonly string[] = [islandPage, staticPage]) {
			const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
			appConfig.integrations = [
				createMockIntegrationPlugin({ name: 'react', extensions: ['.tsx'] }),
				createMockIntegrationPlugin({ name: 'kitajs', extensions: ['.kita.tsx'] }),
			];
			appConfig.absolutePaths.htmlTemplatePath = htmlTemplate;
			const runtime = requireAppRuntime(appConfig);
			for (const reader of readers) {
				runtime.build!.buildInputIndex.register({ consumer: 'server-route-module', key: reader }, [
					reader,
					island,
				]);
			}
			if (!readers.includes(htmlTemplate)) {
				runtime.build!.buildInputIndex.register({ consumer: 'server-route-module', key: htmlTemplate }, [
					htmlTemplate,
				]);
			}
			runtime.build!.buildInputIndex.register({ consumer: 'entrypoint', key: island }, [island]);
			return {
				service: new DevelopmentInvalidationService(appConfig),
				renders: runtime.build!.staticComponentRenders,
				inputIndex: runtime.build!.buildInputIndex,
			};
		}

		const inPlace = { appliesInPlaceOnForeignPages: () => true };

		it('leaves it to HMR when its Integration applies it in place and no route that rendered showed a Component of that Integration as static HTML', async () => {
			const { service, renders } = await createService();
			renders.record(islandPage, [kitaPage]);

			expect(service.planFileChange(island, inPlace)).toMatchObject({
				reloadBrowser: false,
				delegateToHmr: true,
			});
		});

		it('reloads when a route that reads it showed a Component of its Integration as static HTML', async () => {
			const { service, renders } = await createService();
			renders.record(islandPage, [kitaPage]);
			renders.record(staticPage, [kitaPage, staticReact(panel)]);

			expect(service.planFileChange(island, inPlace).reloadBrowser).toBe(true);
		});

		it('ignores a static Component whose own recorded closure does not read it, such as the Html template', async () => {
			const { service, renders } = await createService();
			renders.record(islandPage, [kitaPage, staticReact(htmlTemplate)]);

			expect(service.planFileChange(island, inPlace).reloadBrowser).toBe(false);
		});

		it('reloads when the Html template reads it, since every route renders the template', async () => {
			const { service, renders } = await createService([htmlTemplate]);
			renders.record(islandPage, [kitaPage]);

			expect(service.planFileChange(island, inPlace).reloadBrowser).toBe(true);
		});

		it('reloads when a route of its own Integration that reads it rendered, as all of its HTML is static', async () => {
			const { service, renders } = await createService([reactPage, islandPage]);
			renders.record(islandPage, [kitaPage]);

			expect(service.planFileChange(island, inPlace).reloadBrowser).toBe(false);

			renders.record(reactPage, []);
			expect(service.planFileChange(island, inPlace).reloadBrowser).toBe(true);
		});

		describe('that a hydrated Page reads', () => {
			const missed = { ...inPlace, updatesPage: () => false };

			it('reloads when the update misses the Page and the Page showed a Component of its Integration as static HTML', async () => {
				const { service, renders, inputIndex } = await createService([islandPage]);
				inputIndex.register({ consumer: 'entrypoint', key: islandPage }, [islandPage, island]);
				renders.record(islandPage, [kitaPage]);

				expect(service.planFileChange(island, missed).reloadBrowser).toBe(false);

				renders.record(islandPage, [staticReact(panel)]);

				expect(service.planFileChange(island, missed).reloadBrowser).toBe(true);
				expect(service.planFileChange(island, { ...inPlace, updatesPage: () => true }).reloadBrowser).toBe(
					false,
				);
			});

			it('reloads when a handler file reads it through a view that rendered it as static HTML', async () => {
				const handler = path.resolve('/test/project/src/pages/report.api.ts');
				const view = path.resolve('/test/project/src/views/report.kita.tsx');
				const { service, renders, inputIndex } = await createService([handler]);
				inputIndex.unregister({ consumer: 'entrypoint', key: island });
				inputIndex.register({ consumer: 'server-route-module', key: handler }, [handler, view, island]);

				expect(service.planFileChange(island, missed).reloadBrowser).toBe(false);

				renders.record(view, [staticReact(panel)]);

				expect(service.planFileChange(island, missed).reloadBrowser).toBe(true);
			});

			it('reloads when a handler file reads it for data and its hydrated view does not', async () => {
				const handler = path.resolve('/test/project/src/pages/report.api.ts');
				const view = path.resolve('/test/project/src/views/report.tsx');
				const { service, renders, inputIndex } = await createService([handler]);
				inputIndex.register({ consumer: 'server-route-module', key: handler }, [handler, view, island]);
				inputIndex.register({ consumer: 'entrypoint', key: view }, [view]);
				renders.record(view, []);
				const context = { appliesInPlaceOnForeignPages: () => false, updatesPage: () => true };

				expect(service.planFileChange(island, context).reloadBrowser).toBe(true);
			});

			it('reloads when a handler file that renders a view of its own reads it through another view', async () => {
				const handler = path.resolve('/test/project/src/pages/report.api.kita.tsx');
				const view = path.resolve('/test/project/src/views/report.kita.tsx');
				const { service, renders, inputIndex } = await createService([handler]);
				inputIndex.register({ consumer: 'server-route-module', key: handler }, [handler, view, island]);
				renders.record(handler, []);

				expect(service.planFileChange(island, missed).reloadBrowser).toBe(false);

				renders.record(view, [staticReact(panel)]);

				expect(service.planFileChange(island, missed).reloadBrowser).toBe(true);
			});

			it('stays when it is a Component of the hydrated view of a handler file', async () => {
				const handler = path.resolve('/test/project/src/pages/report.api.ts');
				const view = path.resolve('/test/project/src/views/report.tsx');
				const { service, renders, inputIndex } = await createService([handler]);
				inputIndex.register({ consumer: 'server-route-module', key: handler }, [handler, view, island]);
				inputIndex.register({ consumer: 'entrypoint', key: view }, [view, island]);
				renders.record(view, []);

				expect(service.planFileChange(island, { ...inPlace, updatesPage: () => true }).reloadBrowser).toBe(
					false,
				);
			});

			it('reloads when the update misses the Page and does not apply in place, also for a file no browser module reads', async () => {
				const { service, renders, inputIndex } = await createService([islandPage]);
				inputIndex.unregister({ consumer: 'entrypoint', key: island });
				inputIndex.register({ consumer: 'entrypoint', key: islandPage }, [islandPage]);
				const context = { appliesInPlaceOnForeignPages: () => false, updatesPage: () => false };

				expect(service.planFileChange(island, context).reloadBrowser).toBe(false);

				renders.record(islandPage, []);

				expect(service.planFileChange(island, context).reloadBrowser).toBe(true);
			});
		});

		it('reloads when a route that reads it rendered in another thread, whose Components are unknown', async () => {
			const { service, renders } = await createService();
			renders.record(islandPage, null);

			expect(service.planFileChange(island, inPlace).reloadBrowser).toBe(true);
		});

		it('reloads when its Integration cannot apply it in place, or no Integration answers', async () => {
			const { service } = await createService();

			expect(service.planFileChange(island, { appliesInPlaceOnForeignPages: () => false }).reloadBrowser).toBe(
				true,
			);
			expect(service.planFileChange(island).reloadBrowser).toBe(true);
		});

		it('keeps every static Component a route showed, and an unknown render, across later renders without them', async () => {
			const { service, renders } = await createService();
			renders.record(staticPage, [staticReact(panel)]);
			renders.record(staticPage, [kitaPage]);

			expect(service.planFileChange(island, inPlace).reloadBrowser).toBe(true);

			const islandOnly = await createService([islandPage]);
			islandOnly.renders.record(islandPage, null);
			islandOnly.renders.record(islandPage, [kitaPage]);
			expect(islandOnly.service.planFileChange(island, inPlace).reloadBrowser).toBe(true);
		});
	});

	it('leaves a source to HMR when every server route that reads it is a module the browser loads too', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		const service = new DevelopmentInvalidationService(appConfig);
		const pageModule = path.resolve('/test/project/src/pages/index.tsx');
		const serverPage = path.resolve('/test/project/src/pages/about.kita.tsx');
		const component = path.resolve('/test/project/src/components/clicker.tsx');
		const sharedComponent = path.resolve('/test/project/src/components/shared.tsx');
		const inputIndex = requireBuildRuntime(appConfig).buildInputIndex;
		inputIndex.register({ consumer: 'server-route-module', key: pageModule }, [
			pageModule,
			component,
			sharedComponent,
		]);
		inputIndex.register({ consumer: 'entrypoint', key: pageModule }, [pageModule, component, sharedComponent]);
		inputIndex.register({ consumer: 'server-route-module', key: serverPage }, [serverPage, sharedComponent]);

		expect(service.planFileChange(component)).toMatchObject({
			category: 'source',
			invalidateServerModules: true,
			reloadBrowser: false,
			delegateToHmr: true,
		});
		expect(service.planFileChange(sharedComponent)).toMatchObject({
			category: 'source',
			reloadBrowser: true,
		});
	});

	describe('a source a hydrated Page and a Component of another Integration on it share', () => {
		const react = (componentFile: string) => ({ integrationName: 'react', componentFile });
		const kita = (componentFile: string) => ({ integrationName: 'kitajs', componentFile });
		const inPlace = { appliesInPlaceOnForeignPages: () => true };

		/** A React Page that loads `label.tsx` in the browser, beside `box.kita.tsx` with the source `box`. */
		async function createHydratedPage(box: string) {
			const rootDir = realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-hydrated-page-')));
			onTestFinished(() => rmSync(rootDir, { recursive: true, force: true }));
			const write = (name: string, source: string) => {
				const file = path.join(rootDir, name);
				writeFileSync(file, source);
				return file;
			};
			const files = {
				label: write('label.tsx', "export const LABEL = 'Votes';"),
				shared: write('shared.ts', "export { LABEL } from './label';"),
				box: write('box.kita.tsx', box),
				panel: write('panel.tsx', "import { LABEL } from './label';\nexport const Panel = () => LABEL;"),
				page: write('page.tsx', "import { LABEL } from './label';\nexport default () => LABEL;"),
			};
			const appConfig = await finalizeEcoPagesConfig({ rootDir });
			appConfig.integrations = [
				createMockIntegrationPlugin({ name: 'react', extensions: ['.tsx'] }),
				createMockIntegrationPlugin({ name: 'kitajs', extensions: ['.kita.tsx'] }),
			];
			const { buildInputIndex, staticComponentRenders } = requireBuildRuntime(appConfig);
			buildInputIndex.register({ consumer: 'server-route-module', key: files.page }, Object.values(files));
			buildInputIndex.register({ consumer: 'entrypoint', key: files.page }, [files.page, files.label]);
			return { service: new DevelopmentInvalidationService(appConfig), renders: staticComponentRenders, files };
		}

		it('reloads when the Component imports it, directly or through another module', async () => {
			for (const source of ['./label', './shared']) {
				const { service, renders, files } = await createHydratedPage(`import { LABEL } from '${source}';`);
				renders.record(files.page, [kita(files.box), react(files.page)]);

				expect(service.planFileChange(files.label).reloadBrowser).toBe(true);
			}
		});

		it('leaves it to HMR when no such Component imports it, though the Page does', async () => {
			const { service, renders, files } = await createHydratedPage('export const Box = () => null;');
			renders.record(files.page, [kita(files.box), react(files.page)]);

			expect(service.planFileChange(files.label).reloadBrowser).toBe(false);
		});

		it('leaves it to HMR when the edit applies in place to its Island Hosts', async () => {
			const { service, renders, files } = await createHydratedPage("import { LABEL } from './label';");
			renders.record(files.page, [kita(files.box), react(files.page)]);

			expect(service.planFileChange(files.label, inPlace).reloadBrowser).toBe(false);
		});

		it('reloads then too when the Component shows it through static HTML of its own Integration', async () => {
			const { service, renders, files } = await createHydratedPage("import { Panel } from './panel';");
			renders.record(files.page, [kita(files.box), react(files.panel), react(files.page)]);

			expect(service.planFileChange(files.label, inPlace).reloadBrowser).toBe(true);
		});
	});

	it('announces each applied change batch to the build-input index', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		const announced: string[][] = [];
		requireBuildRuntime(appConfig).buildInputIndex.subscribeToChanges((filePaths) =>
			announced.push([...filePaths]),
		);
		const service = new DevelopmentInvalidationService(appConfig);

		await service.applyDevFileChanges({
			changed: [path.resolve('/test/project/src/lib/helper.ts')],
			created: [],
			deleted: [path.resolve('/test/project/src/styles/old.css')],
		});

		expect(announced).toEqual([
			[path.resolve('/test/project/src/lib/helper.ts'), path.resolve('/test/project/src/styles/old.css')],
		]);
	});

	it('invalidates cached Page Browser Graphs that depend on a changed file', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		const session = requireAppRuntime(appConfig).pageBrowserGraphSession;
		const routeFile = path.resolve('/test/project/src/pages/index.kita.tsx');
		const helperFile = path.resolve('/test/project/src/lib/helper.ts');
		const build = vi.fn(async () => ({
			result: { entryAssets: [], chunkAssets: [] },
			dependencyPaths: new Set([routeFile, helperFile]),
		}));
		const resolveGraph = () =>
			session.resolveGraph(
				{
					integrationName: 'kita',
					routeFile,
					dependencyInstanceKey: '',
					entryFingerprint: 'index',
					policy: 'development',
				},
				new Set([routeFile, helperFile]),
				build,
			);
		await resolveGraph();
		await resolveGraph();
		expect(build).toHaveBeenCalledOnce();
		const service = new DevelopmentInvalidationService(appConfig);

		await service.applyDevFileChanges({ changed: [helperFile], created: [], deleted: [] });

		expect(session.getGraphByRoute('kita', routeFile, 'development')).toBeUndefined();
		await resolveGraph();
		expect(build).toHaveBeenCalledTimes(2);
	});

	it('unregisters route-module inputs when a route is removed', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		const index = requireBuildRuntime(appConfig).buildInputIndex;
		const routeFile = path.resolve('/test/project/src/pages/about.tsx');
		const helperFile = path.resolve('/test/project/src/lib/page-title.ts');
		index.register({ consumer: 'server-route-module', key: routeFile }, [routeFile, helperFile]);
		const service = new DevelopmentInvalidationService(appConfig);

		await service.applyDevFileChanges({ changed: [], created: [], deleted: [routeFile] });

		expect(index.resolveKeys('server-route-module', routeFile)).toEqual([]);
		expect(index.resolveKeys('server-route-module', helperFile)).toEqual([]);
	});

	it('does not treat siblings that share a directory prefix as inside it', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		const service = new DevelopmentInvalidationService(appConfig);

		expect(service.planFileChange(path.resolve('/test/project/src/public/logo.svg'))).toMatchObject({
			category: 'public-asset',
		});
		for (const sibling of ['src/public-api/client.ts', 'src/pages-old/a.ts', 'src/includes-old/a.ts']) {
			expect(service.planFileChange(`/test/project/${sibling}`)).toMatchObject({ category: 'source' });
		}
		expect(service.planFileChange(path.resolve('/test/project/src-old/a.ts'))).toMatchObject({ category: 'other' });
	});

	it('matches directory and root-relative additionalWatchPaths', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		appConfig.additionalWatchPaths = ['src/registry'];
		const service = new DevelopmentInvalidationService(appConfig);

		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/project/src/registry/widget.ts'))).toBe(true);
		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/project/src/registry'))).toBe(true);
		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/project/src/pages/index.tsx'))).toBe(false);
	});

	it('matches universal additionalWatchPaths globs under the root directory', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		appConfig.additionalWatchPaths = ['**/*'];
		const service = new DevelopmentInvalidationService(appConfig);

		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/project/elsewhere/widget.ts'))).toBe(true);
		expect(service.matchesAdditionalWatchPaths('/elsewhere/widget.ts')).toBe(false);
	});

	it('matches additionalWatchPaths globs with intermediate directories', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		appConfig.additionalWatchPaths = ['content/**/*.md'];
		const service = new DevelopmentInvalidationService(appConfig);

		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/project/content/blog/post.md'))).toBe(true);
		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/project/src/post.md'))).toBe(false);
	});

	it('matches a leading ** glob at any depth inside the root directory only', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		appConfig.additionalWatchPaths = ['**/*.config.ts'];
		const service = new DevelopmentInvalidationService(appConfig);

		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/project/packages/ui/vite.config.ts'))).toBe(
			true,
		);
		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/project/src/not-a.config.ts.bak'))).toBe(false);
		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/project/src/config.ts'))).toBe(false);
		expect(service.matchesAdditionalWatchPaths('/elsewhere/vite.config.ts')).toBe(false);
	});

	it('anchors additionalWatchPaths globs at the root directory', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		appConfig.additionalWatchPaths = ['*.css'];
		const service = new DevelopmentInvalidationService(appConfig);

		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/project/global.css'))).toBe(true);
		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/project/src/global.css'))).toBe(false);
	});

	it('matches additionalWatchPaths globs under a root directory with glob characters', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: '/home/me/[client]/site' });
		appConfig.additionalWatchPaths = ['content/**/*.md'];
		const service = new DevelopmentInvalidationService(appConfig);

		expect(service.matchesAdditionalWatchPaths('/home/me/[client]/site/content/blog/post.md')).toBe(true);
		expect(service.matchesAdditionalWatchPaths('/home/me/[client]/site/src/post.md')).toBe(false);
	});

	it('matches additionalWatchPaths globs outside the root directory and with literal brackets', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		appConfig.additionalWatchPaths = ['../shared/**/*.ts', '/abs/data/*.json', 'src/pages/[[]slug]/*.md'];
		const service = new DevelopmentInvalidationService(appConfig);

		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/shared/lib/format.ts'))).toBe(true);
		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/project/lib/format.ts'))).toBe(false);
		expect(service.matchesAdditionalWatchPaths('/abs/data/site.json')).toBe(true);
		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/project/src/pages/[slug]/intro.md'))).toBe(true);
		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/project/src/pages/s/intro.md'))).toBe(false);
	});

	it('matches dot segments only through pattern segments that start with a dot', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		appConfig.additionalWatchPaths = ['**/*.md', '.github/**/*.yml'];
		const service = new DevelopmentInvalidationService(appConfig);

		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/project/docs/intro.md'))).toBe(true);
		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/project/.cache/intro.md'))).toBe(false);
		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/project/docs/.draft.md'))).toBe(false);
		expect(service.matchesAdditionalWatchPaths(path.resolve('/test/project/.github/workflows/ci.yml'))).toBe(true);
	});

	it('marks the invalidated files stale in the dev server graph', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		const graph = stubDevServerGraph(appConfig);
		const service = new DevelopmentInvalidationService(appConfig);
		const page = path.resolve('/test/project/src/pages/index.tsx');

		service.invalidateServerModules([page]);
		expect(graph.markDirty).toHaveBeenCalledExactlyOnceWith([page]);
	});

	it('hands a processor-owned stylesheet a browser module imports to HMR as well as to its Processor', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		appConfig.processors.set('css', new StylesheetProcessor());
		const service = new DevelopmentInvalidationService(appConfig);
		const imported = path.join(appConfig.absolutePaths.srcDir, 'components/card.css');
		const linked = path.join(appConfig.absolutePaths.srcDir, 'styles/main.css');
		requireBuildRuntime(appConfig).buildInputIndex.register(
			{ consumer: 'entrypoint', key: path.join(appConfig.absolutePaths.srcDir, 'components/card.script.ts') },
			[imported],
		);

		expect(service.planFileChange(imported)).toMatchObject({
			category: 'processor-owned-asset',
			processorHandledAsset: true,
			delegateToHmr: true,
		});
		expect(service.planFileChange(linked)).toMatchObject({
			category: 'processor-owned-asset',
			delegateToHmr: false,
		});
	});

	it('reloads the browser for an image, which its importers hold as a value', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		appConfig.processors.set('image', new ImageProcessor());
		const service = new DevelopmentInvalidationService(appConfig);
		const image = path.join(appConfig.absolutePaths.srcDir, 'pages/plant.JPG');
		requireBuildRuntime(appConfig).buildInputIndex.register(
			{ consumer: 'server-route-module', key: path.resolve('/test/project/page.tsx') },
			[image],
		);

		expect(service.planFileChange(image)).toMatchObject({
			category: 'processor-owned-asset',
			invalidateServerModules: true,
			reloadBrowser: true,
		});
	});

	it.each([
		{ kind: 'image' },
		{ kind: 'image', extensions: ['*'], filter: /plant/ },
		{ kind: 'stylesheet', extensions: ['*'] },
		{ kind: 'script' },
	] as const)('leaves a source file to its own category for a capability of %o', async (capability) => {
		class EveryFileProcessor extends ImageProcessor {
			override getAssetCapabilities(): ProcessorAssetCapability[] {
				return [capability as unknown as ProcessorAssetCapability];
			}
		}
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		appConfig.processors.set('every-file', new EveryFileProcessor());
		const service = new DevelopmentInvalidationService(appConfig);
		const { srcDir, pagesDir } = appConfig.absolutePaths;

		expect(service.planFileChange(path.join(pagesDir, 'plant.tsx'))).toMatchObject({ category: 'route-source' });
		expect(service.planFileChange(path.join(srcDir, 'components/plant.tsx'))).toMatchObject({ category: 'source' });
	});

	it('invalidates server modules for a public file or processor-owned asset a route module read', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		appConfig.processors.set('css', new StylesheetProcessor());
		const service = new DevelopmentInvalidationService(appConfig);
		const publicFile = path.join(appConfig.absolutePaths.publicDir, 'data.json');
		const stylesheet = path.join(appConfig.absolutePaths.srcDir, 'styles/main.css');
		const unreadStylesheet = path.join(appConfig.absolutePaths.srcDir, 'styles/other.css');
		requireBuildRuntime(appConfig).buildInputIndex.register(
			{ consumer: 'server-route-module', key: path.resolve('/test/project/page.tsx') },
			[publicFile, stylesheet],
		);

		expect(service.planFileChange(publicFile)).toMatchObject({
			category: 'public-asset',
			invalidateServerModules: true,
			reloadBrowser: true,
		});
		expect(service.planFileChange(stylesheet)).toMatchObject({
			category: 'processor-owned-asset',
			invalidateServerModules: true,
			processorHandledAsset: true,
			delegateToHmr: false,
		});
		expect(service.planFileChange(unreadStylesheet).invalidateServerModules).toBe(false);

		const graph = stubDevServerGraph(appConfig);
		await service.applyDevFileChanges({ changed: [stylesheet], created: [], deleted: [] });
		expect(graph.markDirty).toHaveBeenCalledExactlyOnceWith([stylesheet]);

		await service.applyDevFileChanges({ changed: [unreadStylesheet], created: [], deleted: [] });
		expect(graph.markDirty).toHaveBeenCalledOnce();
	});

	it('does not treat watch-only processors as asset owners', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		appConfig.processors.set('content', new ContentCollectionProcessor());

		const service = new DevelopmentInvalidationService(appConfig);

		expect(
			service.planFileChange(path.resolve('/test/project/src/content/docs/getting-started.mdx')),
		).toMatchObject({
			category: 'source',
			invalidateServerModules: true,
			delegateToHmr: true,
			processorHandledAsset: false,
		});
	});

	it('classifies eco.config and dotenv files as runtime-restart', async () => {
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-runtime-restart-')));
		const configPath = path.join(rootDir, 'eco.config.ts');
		const envPath = path.join(rootDir, '.env');

		try {
			writeFileSync(configPath, 'export default {}');
			writeFileSync(envPath, 'ECOPAGES_PORT=3000\n');
			const appConfig = await finalizeEcoPagesConfig({ rootDir }, { configFilePath: configPath });
			const service = new DevelopmentInvalidationService(appConfig);

			expect(service.planFileChange(configPath)).toMatchObject({ category: 'runtime-restart' });
			expect(service.planFileChange(envPath)).toMatchObject({ category: 'runtime-restart' });
			expect(service.planFileChange(path.join(rootDir, 'src/pages/index.tsx'))).not.toMatchObject({
				category: 'runtime-restart',
			});
		} finally {
			rmSync(rootDir, { recursive: true, force: true });
		}
	});

	it('classifies a project file the config imports as runtime-restart', async () => {
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-config-import-restart-')));
		const configPath = path.join(rootDir, 'eco.config.ts');
		const optionsPath = path.join(rootDir, 'mdx-plugin-options.ts');

		try {
			writeFileSync(optionsPath, 'export const options = { a: 1 };\n');
			writeFileSync(configPath, 'export default {}');
			const appConfig = await finalizeEcoPagesConfig({ rootDir }, { configFilePath: configPath });
			appConfig.absolutePaths.configModuleFiles = [configPath, optionsPath];
			const service = new DevelopmentInvalidationService(appConfig);

			expect(service.planFileChange(optionsPath)).toMatchObject({ category: 'runtime-restart' });
			expect(service.isConfigModuleFile(optionsPath)).toBe(false);
			expect(service.planFileChange(path.join(rootDir, 'src/pages/index.tsx'))).not.toMatchObject({
				category: 'runtime-restart',
			});
		} finally {
			rmSync(rootDir, { recursive: true, force: true });
		}
	});

	it('marks a 50-file batch dirty with one server invalidation and one page cache invalidation', async () => {
		vi.stubEnv('NODE_ENV', 'development');
		const rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-dev-file-batch-')));
		let appConfig: Awaited<ReturnType<typeof finalizeEcoPagesConfig>> | undefined;

		try {
			appConfig = await finalizeEcoPagesConfig({ rootDir });
			const runtime = requireAppRuntime(appConfig);
			const graph = stubDevServerGraph(appConfig);
			const pageCache = new PageCacheService();
			runtime.pageCache = pageCache;
			const invalidateHtml = vi.spyOn(pageCache, 'invalidateBySourceDependencyPaths');
			const service = new DevelopmentInvalidationService(appConfig);
			const changed = Array.from({ length: 50 }, (_, index) =>
				path.join(rootDir, 'src/pages', `page-${index}.tsx`),
			);

			await service.applyDevFileChanges({ changed, created: [], deleted: [] });

			expect(graph.markDirty).toHaveBeenCalledOnce();
			expect(graph.markDirty.mock.calls[0]?.[0]).toHaveLength(50);
			expect(invalidateHtml).toHaveBeenCalledTimes(1);
			expect(invalidateHtml.mock.calls[0]?.[0]).toHaveLength(50);
		} finally {
			if (appConfig) {
				requireAppRuntime(appConfig).pageCache = null;
			}
			rmSync(rootDir, { recursive: true, force: true });
		}
	});

	it('plans created and deleted pages in one batch without rebuilding them', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		const moduleLoader = requireAppRuntime(appConfig).moduleLoader;
		const graph = stubDevServerGraph(appConfig);
		let imported = false;
		vi.spyOn(moduleLoader, 'importModule').mockImplementation(async <T = unknown>() => {
			imported = true;
			return {} as T;
		});
		const service = new DevelopmentInvalidationService(appConfig);
		const created = path.resolve('/test/project/src/pages/new-page.tsx');
		const deleted = path.resolve('/test/project/src/pages/old-page.tsx');

		const applied = await service.applyDevFileChanges({
			changed: [],
			created: [created],
			deleted: [deleted],
		});

		expect(applied.refreshRoutes).toBe(true);
		expect(applied.files).toHaveLength(2);
		expect(graph.markDirty).toHaveBeenCalledOnce();
		expect(imported).toBe(false);
	});

	it('does not drop cached HTML when a processor-owned stylesheet is created', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		appConfig.processors.set('css', new StylesheetProcessor());
		const pageCache = new PageCacheService();
		requireAppRuntime(appConfig).pageCache = pageCache;
		const clearHtml = vi.spyOn(pageCache, 'clear');
		const service = new DevelopmentInvalidationService(appConfig);

		await service.applyDevFileChanges({
			changed: [],
			created: [path.resolve('/test/project/src/styles/main.css')],
			deleted: [],
		});

		expect(clearHtml).not.toHaveBeenCalled();
		requireAppRuntime(appConfig).pageCache = null;
	});

	it('evicts only the cached HTML documents that recorded a changed processor-owned stylesheet', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		appConfig.processors.set('css', new StylesheetProcessor());
		const runtime = requireAppRuntime(appConfig);
		const pageCache = new PageCacheService({ dependencyIndex: runtime.build!.buildInputIndex });
		runtime.pageCache = pageCache;
		const clearHtml = vi.spyOn(pageCache, 'clear');
		const invalidateHtml = vi.spyOn(pageCache, 'invalidateBySourceDependencyPaths');
		const service = new DevelopmentInvalidationService(appConfig);

		await service.applyDevFileChanges({
			changed: [path.resolve('/test/project/src/styles/main.css')],
			created: [],
			deleted: [],
		});

		expect(clearHtml).not.toHaveBeenCalled();
		expect(invalidateHtml).toHaveBeenCalledWith([path.resolve('/test/project/src/styles/main.css')]);
		runtime.pageCache = null;
	});

	it('evicts only the cached HTML documents that recorded a changed source file', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		const runtime = requireAppRuntime(appConfig);
		const pageCache = new PageCacheService({ dependencyIndex: runtime.build!.buildInputIndex });
		runtime.pageCache = pageCache;
		const clearHtml = vi.spyOn(pageCache, 'clear');
		const service = new DevelopmentInvalidationService(appConfig);
		const changedSource = path.resolve('/test/project/src/components/dependency-discovery/counter.lit.tsx');
		let affectedRenders = 0;
		let unrelatedRenders = 0;
		const renderAffected = async () => {
			affectedRenders += 1;
			return {
				html: `<p>affected ${affectedRenders}</p>`,
				strategy: 'static' as const,
				sourceDependencyPaths: [changedSource],
			};
		};
		const renderUnrelated = async () => {
			unrelatedRenders += 1;
			return {
				html: `<p>unrelated ${unrelatedRenders}</p>`,
				strategy: 'static' as const,
				sourceDependencyPaths: [path.resolve('/test/project/src/components/other.tsx')],
			};
		};

		await pageCache.getOrCreate('/affected', renderAffected);
		await pageCache.getOrCreate('/unrelated', renderUnrelated);

		await service.applyDevFileChanges({
			changed: [changedSource],
			created: [],
			deleted: [],
		});

		await pageCache.getOrCreate('/affected', renderAffected);
		await pageCache.getOrCreate('/unrelated', renderUnrelated);

		expect(clearHtml).not.toHaveBeenCalled();
		expect(affectedRenders).toBe(2);
		expect(unrelatedRenders).toBe(1);
		runtime.pageCache = null;
	});

	it('evicts the cached HTML of a page whose modules read a changed public file', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		const runtime = requireAppRuntime(appConfig);
		const pageCache = new PageCacheService({ dependencyIndex: runtime.build!.buildInputIndex });
		runtime.pageCache = pageCache;
		const service = new DevelopmentInvalidationService(appConfig);
		const publicImage = path.join(appConfig.absolutePaths.publicDir, 'plant.jpg');
		runtime.build!.buildInputIndex.register(
			{ consumer: 'server-route-module', key: path.resolve('/test/project/page.tsx') },
			[publicImage],
		);
		const render = vi.fn(async () => ({
			html: '<img>',
			strategy: 'static' as const,
			sourceDependencyPaths: [publicImage],
		}));

		await pageCache.getOrCreate('/', render);
		await service.applyDevFileChanges({ changed: [publicImage], created: [], deleted: [] });
		await pageCache.getOrCreate('/', render);

		expect(render).toHaveBeenCalledTimes(2);
		runtime.pageCache = null;
	});

	it('clears cached HTML when an additional watch path has no page-level dependency mapping', async () => {
		const appConfig = await finalizeEcoPagesConfig({ rootDir: path.resolve('/test/project') });
		appConfig.additionalWatchPaths = ['data'];
		const runtime = requireAppRuntime(appConfig);
		const pageCache = new PageCacheService({ dependencyIndex: runtime.build!.buildInputIndex });
		runtime.pageCache = pageCache;
		const clearHtml = vi.spyOn(pageCache, 'clear');
		const service = new DevelopmentInvalidationService(appConfig);
		let renders = 0;

		await pageCache.getOrCreate('/page', async () => ({
			html: `<p>${++renders}</p>`,
			strategy: 'static',
			sourceDependencyPaths: [path.resolve('/test/project/src/pages/page.tsx')],
		}));

		await service.applyDevFileChanges({
			changed: [path.resolve('/test/project/data/site.json')],
			created: [],
			deleted: [],
		});

		await pageCache.getOrCreate('/page', async () => ({
			html: `<p>${++renders}</p>`,
			strategy: 'static',
			sourceDependencyPaths: [path.resolve('/test/project/src/pages/page.tsx')],
		}));

		expect(clearHtml).toHaveBeenCalledTimes(1);
		expect(renders).toBe(2);
		runtime.pageCache = null;
	});
});
