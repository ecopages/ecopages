import assert from 'node:assert/strict';
import fs from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { inspect } from 'node:util';
import { describe, test, vi } from 'vitest';
import { requireBuildQueue } from '../../../build/runtime/build-queue.ts';
import { DEV_TRANSFORM_URL_PREFIX } from '../../../dev/transform-server/dev-transform-url.ts';
import { requireAppRuntime, requireBuildRuntime } from '../../../utils/app-runtime.ts';
import { finalizeEcoPagesConfig } from '../../../config/assembly/finalize-config.ts';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import { createTempRoot, startHmrManager, writeSourceFile } from './hmr-manager.test-helpers.ts';
import { createBuildSuccess } from '../../../__fixtures__/build/build-result.ts';
import { contentHash } from '../../../utils/content-hash.ts';

const PAGE_SOURCE = 'export default function Page() { return null; }';

/**
 * Every runtime's manager runs this suite.
 *
 * @remarks
 * What only one runtime does lives beside its manager, as `node-hmr-manager.test.ts` does for the Node
 * overrides. `create` gets an app config so a test can arrange it first.
 */
const runtimes = [
	{
		name: 'node',
		async create(config: EcoPagesAppConfig, subscriberCount = 0): Promise<ReturnType<typeof startHmrManager>> {
			return startHmrManager(config, subscriberCount);
		},
	},
] as const;

describe.each(runtimes)('shared HMR manager contract: $name', ({ create }) => {
	async function createAt(rootDir: string, subscriberCount = 0) {
		return create(await finalizeEcoPagesConfig({ rootDir }), subscriberCount);
	}

	test('resolves a package to the URL its importers import, in place of the removed rewriteModuleImports and getResolvedScriptOutput', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-removed-members');
		fs.writeFileSync(path.join(rootDir, 'package.json'), '{"name":"app","type":"module"}');
		writeSourceFile(
			rootDir,
			'node_modules/boot-lib/package.json',
			'{"name":"boot-lib","type":"module","module":"index.js"}',
		);
		writeSourceFile(rootDir, 'node_modules/boot-lib/index.js', "export const marker = 'boot-lib';");
		const importer = writeSourceFile(rootDir, 'src/components/boot.ts', "export { marker } from 'boot-lib';");
		const { manager } = await createAt(rootDir);

		assert.equal('rewriteModuleImports' in manager, false);
		assert.equal('getResolvedScriptOutput' in manager, false);
		const url = await manager.resolveModuleUrl('boot-lib', path.join(rootDir, 'package.json'));
		assert.match(url, /^\/assets\/vendors\/boot-lib\.[0-9a-f]+\.js\?g=[\w.]+$/u);
		const importerUrl = await manager.registerEntrypoint(importer);
		const served = await manager.tryHandleDevClientRequest(new Request(`http://localhost${importerUrl}`));
		const code = (await served?.text()) ?? '';
		assert.ok(code.includes(url), code);
	});

	test('registers several modules in one call so their packages join one vendor build', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-register-many');
		fs.writeFileSync(path.join(rootDir, 'package.json'), '{"name":"app","type":"module"}');
		for (const name of ['lib-a', 'lib-b']) {
			writeSourceFile(
				rootDir,
				`node_modules/${name}/package.json`,
				`{"name":"${name}","type":"module","module":"index.js"}`,
			);
			writeSourceFile(rootDir, `node_modules/${name}/index.js`, `export const marker = '${name}';`);
		}
		const islandA = writeSourceFile(rootDir, 'src/components/a.ts', "export { marker } from 'lib-a';");
		const islandB = writeSourceFile(rootDir, 'src/components/b.ts', "export { marker } from 'lib-b';");
		const { manager } = await createAt(rootDir);
		const { BrowserBundleService } = await import('../../../assets/browser-bundle.service.ts');
		const bundle = vi.spyOn(BrowserBundleService.prototype, 'bundle');

		await manager.registerEntrypoints([islandA, islandB]);

		const vendorBuilds = bundle.mock.calls
			.filter(([options]) => options.lane === 'build')
			.map(([options]) => Object.values(options.entrypoints as Record<string, string>).join(' '));
		const withPackages = vendorBuilds.filter((entries) => /lib-a|lib-b/u.test(entries));
		assert.equal(withPackages.length, 1, withPackages.join('\n'));
		assert.match(withPackages[0]!, /lib-a/u);
		assert.match(withPackages[0]!, /lib-b/u);
		bundle.mockRestore();
	});

	test('shares one transform URL across concurrent page registrations', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-register');
		const entrypointPath = writeSourceFile(rootDir, 'src/pages/react-lab.tsx', PAGE_SOURCE);
		const { manager } = await createAt(rootDir);

		const [firstUrl, secondUrl] = await Promise.all([
			manager.registerEntrypoint(entrypointPath),
			manager.registerEntrypoint(entrypointPath),
		]);

		assert.equal(firstUrl, `${DEV_TRANSFORM_URL_PREFIX}/pages/react-lab.tsx`);
		assert.equal(secondUrl, `${DEV_TRANSFORM_URL_PREFIX}/pages/react-lab.tsx`);
	});

	test('knows a Layout only from the layouts Pages referenced, wherever its file lives', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-layout-identity');
		const shell = writeSourceFile(rootDir, 'src/shells/app-shell.tsx', PAGE_SOURCE);
		const helper = writeSourceFile(rootDir, 'src/layouts/utils.tsx', PAGE_SOURCE);
		const config = await finalizeEcoPagesConfig({ rootDir });
		const { manager } = await create(config);
		requireAppRuntime(config).layoutFiles.add(path.resolve(shell));

		const context = manager.getDefaultContext();

		assert.equal(context.isLayoutFile(shell), true);
		assert.equal(context.isLayoutFile(helper), false);
		assert.equal(context.isPageFile(shell), false);
	});

	test('registers unowned page entrypoints with dev transform URLs', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-transform-url');
		const entrypointPath = writeSourceFile(rootDir, 'src/pages/react-content.mdx', '# Hello');
		const { manager } = await createAt(rootDir);

		const outputUrl = await manager.registerEntrypoint(entrypointPath);

		assert.equal(outputUrl, `${DEV_TRANSFORM_URL_PREFIX}/pages/react-content.mdx`);
		assert.equal(manager.getWatchedFiles().has(path.resolve(entrypointPath)), true);
	});

	test('registers a second page after the first page is already watched', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-second-page');
		const firstEntrypoint = writeSourceFile(rootDir, 'src/pages/about.tsx', PAGE_SOURCE);
		const secondEntrypoint = writeSourceFile(rootDir, 'src/pages/index.tsx', PAGE_SOURCE);
		const { manager } = await createAt(rootDir);

		const firstUrl = await manager.registerEntrypoint(firstEntrypoint);
		const secondUrl = await manager.registerEntrypoint(secondEntrypoint);

		assert.equal(firstUrl, `${DEV_TRANSFORM_URL_PREFIX}/pages/about.tsx`);
		assert.equal(secondUrl, `${DEV_TRANSFORM_URL_PREFIX}/pages/index.tsx`);
		assert.equal(manager.getWatchedFiles().size, 2);
	});

	test('registering a page returns its URL without dispatching a file change or broadcasting', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-silent-register');
		const entrypointPath = writeSourceFile(rootDir, 'src/pages/index.tsx', PAGE_SOURCE);
		const { manager, broadcasts } = await createAt(rootDir, 1);
		const handleFileChanges = vi.spyOn(manager, 'handleFileChanges');

		const outputUrl = await manager.registerEntrypoint(entrypointPath);

		assert.equal(outputUrl, `${DEV_TRANSFORM_URL_PREFIX}/pages/index.tsx`);
		assert.equal(handleFileChanges.mock.calls.length, 0);
		assert.deepEqual(broadcasts, []);
	});

	test('registers an explicit script entrypoint at its dev transform URL after compiling only it to crawl its imports', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-script-register');
		const entrypointPath = writeSourceFile(rootDir, 'src/script.ts', 'console.log("hello");');
		const { manager } = await createAt(rootDir);
		const buildQueue = requireBuildQueue(manager.appConfig);
		const buildCalls: string[] = [];
		buildQueue.build = vi.fn(async (options) => {
			buildCalls.push(...Object.values(options.entrypoints as Record<string, string>));
			return createBuildSuccess({ outputs: [{ path: '/tmp/unused.js' }] });
		});

		const resolved = await manager.registerScriptEntrypoint(entrypointPath);

		assert.equal(resolved.outputUrl, `${DEV_TRANSFORM_URL_PREFIX}/script.ts`);
		assert.equal(resolved.outputPath, path.resolve(entrypointPath));
		assert.deepEqual(buildCalls, [path.fromNative(fs.realpathSync(entrypointPath))]);
	});

	test('registering one script entrypoint does not rebuild previously watched script entrypoints', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-script-targeted-register');
		const firstEntrypoint = writeSourceFile(rootDir, 'src/first.script.ts', 'console.log("first");');
		const secondEntrypoint = writeSourceFile(rootDir, 'src/second.script.ts', 'console.log("second");');
		const { manager } = await createAt(rootDir);
		const buildQueue = requireBuildQueue(manager.appConfig);
		const buildCalls: string[][] = [];
		buildQueue.build = vi.fn(async (options) => {
			buildCalls.push((options.entrypoints as string[]).map(String));
			return createBuildSuccess();
		});

		await manager.registerScriptEntrypoint(firstEntrypoint);
		await manager.registerScriptEntrypoint(secondEntrypoint);

		assert.deepEqual(buildCalls, []);
		assert.equal(
			manager.getRegisteredEntrypoints().get(firstEntrypoint)?.outputUrl,
			`${DEV_TRANSFORM_URL_PREFIX}/first.script.ts`,
		);
		assert.equal(
			manager.getRegisteredEntrypoints().get(secondEntrypoint)?.outputUrl,
			`${DEV_TRANSFORM_URL_PREFIX}/second.script.ts`,
		);
	});

	test('stop clears retained registration state', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-stop');
		const entrypointPath = writeSourceFile(rootDir, 'src/pages/react-content.tsx', PAGE_SOURCE);
		const dependencyPath = writeSourceFile(rootDir, 'src/lib/shared.ts', 'export const shared = 1;');
		const config = await finalizeEcoPagesConfig({ rootDir });
		const runtime = requireAppRuntime(config);
		const { manager } = await create(config);
		await manager.registerEntrypoint(entrypointPath);
		const dependencyGraph = manager.getDefaultContext().getEntrypointDependencyGraph();
		runtime.build!.buildInputIndex.register({ consumer: 'entrypoint', key: path.resolve(entrypointPath) }, [
			entrypointPath,
			dependencyPath,
		]);
		assert.equal(dependencyGraph.getDependencyEntrypoints(dependencyPath).size, 1);

		manager.stop();

		assert.equal(manager.getWatchedFiles().size, 0);
		assert.equal(dependencyGraph.getDependencyEntrypoints(dependencyPath).size, 0);
	});

	test('records entrypoint dependencies in the app build input index', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-dependency-graph');
		const entrypointPath = writeSourceFile(rootDir, 'src/pages/react-content.tsx', PAGE_SOURCE);
		const dependencyPath = writeSourceFile(rootDir, 'src/lib/shared.ts', 'export const shared = 1;');
		const config = await finalizeEcoPagesConfig({ rootDir });
		const runtime = requireAppRuntime(config);

		const { manager } = await create(config);
		const graph = manager.getDefaultContext().getEntrypointDependencyGraph();
		runtime.build!.buildInputIndex.register({ consumer: 'entrypoint', key: path.resolve(entrypointPath) }, [
			entrypointPath,
			dependencyPath,
		]);

		assert.deepEqual(graph.getDependencyEntrypoints(dependencyPath), new Set([path.resolve(entrypointPath)]));
		assert.deepEqual(runtime.build!.buildInputIndex.resolveKeys('entrypoint', dependencyPath), [
			path.resolve(entrypointPath),
		]);
	});

	test('binds a registered entrypoint in the build input index before the browser requests it', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-registered-binding');
		const entrypointPath = writeSourceFile(rootDir, 'src/pages/react-content.tsx', PAGE_SOURCE);
		const { manager } = await createAt(rootDir);

		await manager.registerEntrypoint(entrypointPath);

		assert.deepEqual(
			requireBuildRuntime(manager.appConfig).buildInputIndex.sourcePaths({
				consumer: 'entrypoint',
				key: path.resolve(entrypointPath),
			}),
			[path.resolve(entrypointPath)],
		);
	});

	test('records HMR dependencies in the app build input index', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-shared-build-index');
		const entrypointPath = writeSourceFile(
			rootDir,
			'src/pages/index.tsx',
			"import { data } from '../shared/page-data.ts';\nexport default function Page() { return data; }\n",
		);
		const dependencyPath = writeSourceFile(rootDir, 'src/shared/page-data.ts', 'export const data = 1;\n');
		const { manager } = await createAt(rootDir);
		const outputUrl = await manager.registerEntrypoint(entrypointPath);
		const response = await manager.tryHandleDevClientRequest(new Request(`http://localhost${outputUrl}`));

		assert.equal(response?.status, 200);
		assert.deepEqual(
			requireBuildRuntime(manager.appConfig).buildInputIndex.resolveKeys('entrypoint', dependencyPath),
			[path.resolve(entrypointPath)],
		);
	});

	test('broadcasts the dev transform URL as an update when a registered page source changes', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-page-update');
		const entrypointPath = writeSourceFile(rootDir, 'src/pages/about.tsx', PAGE_SOURCE);
		const { manager, broadcasts } = await createAt(rootDir, 1);

		await manager.registerEntrypoint(entrypointPath);
		await manager.handleFileChanges([entrypointPath]);

		assert.equal(broadcasts.length, 1);
		assert.equal(broadcasts[0]?.type, 'update');
		assert.equal(broadcasts[0]?.path, `${DEV_TRANSFORM_URL_PREFIX}/pages/about.tsx`);
	});

	test('leaves server modules of a registered entrypoint edit to the watcher batch', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-no-second-invalidation');
		const entrypointPath = writeSourceFile(rootDir, 'src/pages/react-content.tsx', PAGE_SOURCE);
		const config = await finalizeEcoPagesConfig({ rootDir });
		const importModule = vi.fn(async () => ({}));
		const markDirty = vi.fn();
		requireAppRuntime(config).moduleLoader = { importModule } as never;
		requireAppRuntime(config).devServerGraph = { markDirty } as never;
		const { manager } = await create(config, 1);
		manager.setEnabled(true);

		await manager.registerEntrypoint(entrypointPath);
		await manager.handleFileChanges([entrypointPath]);

		assert.equal(markDirty.mock.calls.length, 0);
		assert.equal(importModule.mock.calls.length, 0);
	});

	test('registers script-change handlers on the session and clears runtime.build!.hmr on stop', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-script-handler-session');
		const scriptPath = path.join(rootDir, 'src', 'counter.script.ts');
		fs.mkdirSync(path.dirname(scriptPath), { recursive: true });
		fs.writeFileSync(scriptPath, 'export const count = 1;\n', 'utf8');
		const config = await finalizeEcoPagesConfig({ rootDir });
		const handler = vi.fn();

		const { manager: firstManager } = await create(config);
		assert.equal(requireBuildRuntime(config).hmr, firstManager);
		firstManager.onScriptEntrypointChanged(handler);
		await firstManager.registerScriptEntrypoint(scriptPath);

		firstManager.stop();
		assert.equal(requireBuildRuntime(config).hmr, null);

		const { manager: secondManager } = await create(config);
		assert.equal(requireBuildRuntime(config).hmr, secondManager);
		secondManager.onScriptEntrypointChanged(handler);
		await secondManager.registerScriptEntrypoint(scriptPath);

		fs.writeFileSync(scriptPath, 'export const count = 2;\n', 'utf8');
		await secondManager.handleFileChanges([scriptPath]);

		assert.equal(handler.mock.calls.length, 1);
		assert.deepEqual(handler.mock.calls[0], [scriptPath]);
	});

	test('stamps the vendor graph version into every HTML page it serves', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-vendor-graph-stamp');
		const { manager } = await createAt(rootDir);
		manager.setEnabled(true);

		const html = await (
			await manager.injectDevClientRuntimes(
				new Response('<html><head><title>x</title></head><body></body></html>', {
					headers: { 'Content-Type': 'text/html' },
				}),
				0,
			)
		).text();

		assert.ok(
			html.includes(`<meta name="eco-browser-build" content="${manager.getBrowserBuildId()}" data-eco-dev>`),
			html,
		);
	});

	test("keeps a page's own import map the only one, so the page's bare imports still resolve", async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-page-import-map');
		const { manager } = await createAt(rootDir);
		manager.setEnabled(true);
		const importMap = '<script type="importmap">{"imports":{"widget":"/widget.js"}}</script>';

		const html = await (
			await manager.injectDevClientRuntimes(
				new Response(`<html><head>${importMap}<script type="module">import 'widget';</script></head></html>`, {
					headers: { 'Content-Type': 'text/html' },
				}),
				0,
			)
		).text();

		assert.ok(html.includes(importMap), html);
		assert.equal(html.match(/type="importmap"/gu)?.length, 1, html);
	});

	test('tells a connecting client of a page rendered at another vendor graph version to reload', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-vendor-graph-handshake');
		const { manager } = await createAt(rootDir);
		const sent = (pageVersion: string | null) => {
			const messages: unknown[] = [];
			manager.greetClient(
				{ send: (payload) => messages.push(JSON.parse(payload)) },
				{ build: pageVersion, change: null },
			);
			return messages;
		};

		assert.deepEqual(sent('stale.0'), [{ type: 'reload', reason: 'outdated-build' }]);
		assert.deepEqual(sent(manager.getBrowserBuildId()), []);
		assert.deepEqual(sent(null), []);
	});

	test('tells a connecting client that missed a change of the source to reload, and no other', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-missed-change');
		const { manager, changes } = await createAt(rootDir);
		const build = manager.getBrowserBuildId();
		const sent = (change: number | null, pageBuild = build) => {
			const messages: unknown[] = [];
			manager.greetClient(
				{ send: (payload) => messages.push(JSON.parse(payload)) },
				{ build: pageBuild, change },
			);
			return messages;
		};
		const rendered = manager.getLatestChange();
		assert.deepEqual(sent(rendered), []);

		manager.broadcast({ type: 'reload' });

		assert.deepEqual(changes, [rendered + 1]);
		assert.equal(manager.getLatestChange(), rendered + 1);
		assert.deepEqual(sent(rendered), [{ type: 'reload', reason: 'missed-change' }]);
		assert.deepEqual(sent(rendered, 'other-process.0'), [{ type: 'reload', reason: 'outdated-build' }]);
		assert.deepEqual(sent(manager.getLatestChange()), []);
		assert.deepEqual(sent(null), []);
	});

	test('counts no change for an event that leaves the page as it is', async () => {
		const { manager } = await createAt(createTempRoot('ecopages-hmr-contract-no-change'));
		const before = manager.getLatestChange();

		manager.broadcast({ type: 'error', message: 'broken' });
		manager.broadcast({ type: 'errors-changed' });
		manager.broadcast({ type: 'reload', reason: 'outdated-build' });

		assert.equal(manager.getLatestChange(), before);
	});

	test('reports an alternate core copy imported by a vendor through the dev build-error overlay', async () => {
		const rootDir = createTempRoot('ecopages-hmr-contract-duplicate-core');
		writeSourceFile(
			rootDir,
			'node_modules/alternate-core-user/package.json',
			'{"name":"alternate-core-user","type":"module","exports":"./index.js"}',
		);
		const vendor = writeSourceFile(
			rootDir,
			'node_modules/alternate-core-user/index.js',
			"export { copy } from '@ecopages/core/client';",
		);
		const alternate = 'node_modules/alternate-core-user/node_modules/@ecopages/core';
		writeSourceFile(
			rootDir,
			`${alternate}/package.json`,
			'{"name":"@ecopages/core","type":"module","exports":{"./client":"./client.js"}}',
		);
		const alternateClient = writeSourceFile(rootDir, `${alternate}/client.js`, 'export const copy = 2;');
		const entrypoint = writeSourceFile(
			rootDir,
			'src/pages/probe.ts',
			"export { copy } from 'alternate-core-user';",
		);
		const { manager, broadcasts } = await createAt(rootDir);
		const url = await manager.registerEntrypoint(entrypoint);

		const vendorName = `alternate-core-user.${contentHash(path.fromNative(fs.realpathSync(vendor)), 8)}.js`;
		const vendorResponse = await manager.tryHandleDevClientRequest(
			new Request(`http://localhost/assets/vendors/${vendorName}`),
		);
		assert.equal(vendorResponse?.status, 500);
		const vendorMessage = await vendorResponse.text();
		assert.ok(broadcasts.some((event) => event.type === 'error' && event.message === vendorMessage));

		const response = await manager.tryHandleDevClientRequest(new Request(`http://localhost${url}`));

		assert.equal(response?.status, 500);
		const message = await response.text();
		assert.ok(message.includes(path.dirname(path.fromNative(fs.realpathSync(alternateClient)))), message);
		assert.ok(
			message.includes(
				path.resolve(path.dirname(path.fromFileUrl(import.meta.resolve('@ecopages/core/client'))), '..'),
			),
			message,
		);
		assert.ok(broadcasts.some((event) => event.type === 'error' && event.message === message));
	});

	describe('when the Dev Toolbar runtime fails', () => {
		test('keeps HMR on and logs when the Dev Toolbar package is not installed', async () => {
			const rootDir = createTempRoot('ecopages-hmr-contract-toolbar-missing');
			const config = await finalizeEcoPagesConfig({
				rootDir,
				devToolbar: { package: '@ecopages/missing-dev-toolbar' },
			});
			const { manager } = await create(config);
			manager.setEnabled(true);
			const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

			await assert.doesNotReject(() => manager.ensureRuntimeReady());

			assert.equal(manager.isEnabled(), true);
			assert.match(errorSpy.mock.calls.flat().join(' '), /Could not bundle the Dev Toolbar/);
		});

		test('keeps HMR on and logs when the Dev Toolbar package fails to bundle', async () => {
			const rootDir = createTempRoot('ecopages-hmr-contract-toolbar-bundle-failure');
			const packageDir = path.join(rootDir, 'node_modules', 'broken-dev-toolbar');
			fs.mkdirSync(path.join(packageDir, 'src'), { recursive: true });
			fs.writeFileSync(
				path.join(packageDir, 'package.json'),
				'{"name":"broken-dev-toolbar","type":"module","exports":"./src/bootstrap.js"}',
				'utf8',
			);
			fs.writeFileSync(path.join(packageDir, 'src', 'bootstrap.js'), 'export const broken = ;', 'utf8');
			const config = await finalizeEcoPagesConfig({ rootDir, devToolbar: { package: 'broken-dev-toolbar' } });
			const { manager } = await create(config);
			manager.setEnabled(true);
			const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

			await assert.doesNotReject(() => manager.ensureRuntimeReady());

			assert.equal(manager.isEnabled(), true);
			assert.match(errorSpy.mock.calls.flat().join(' '), /Could not bundle the Dev Toolbar/);
			const logged = inspect(errorSpy.mock.calls.flat(), { depth: 5 });
			assert.match(logged, /\[dev-transform\].*broken-dev-toolbar/);
			assert.match(logged, /bootstrap\.js/);
			const html = await manager.injectDevClientRuntimes(new Response('<html><head></head></html>'), 0);
			const body = await html.text();
			assert.match(body, /<script type="module" src="\/assets\/vendors\/[^"]*hmr-runtime\./);
			assert.equal(body.match(/<script type="module" /gu)?.length, 1);
		});

		test('names the current vendor graph version on every dev module URL of a page, whatever version its render wrote', async () => {
			const rootDir = createTempRoot('ecopages-hmr-contract-stamp-page');
			fs.writeFileSync(path.join(rootDir, 'package.json'), '{"name":"app","type":"module"}');
			const { manager } = await create(await finalizeEcoPagesConfig({ rootDir }));
			manager.setEnabled(true);
			assert.equal(await manager.ensureRuntimeReady(), true);

			const html = await (
				await manager.injectDevClientRuntimes(
					new Response(
						'<html><head></head><script src="/assets/__eco_dev__/a.js?v=abc&g=stale.0"></script></html>',
					),
					0,
				)
			).text();

			assert.ok(html.includes(`/assets/__eco_dev__/a.js?v=abc&g=${manager.getBrowserBuildId()}"`), html);
			assert.ok(!html.includes('stale.0'), html);
		});

		test('injects the toolbar at its new URL after an install moves its entry', async () => {
			const rootDir = createTempRoot('ecopages-hmr-contract-toolbar-moved');
			fs.writeFileSync(path.join(rootDir, 'package.json'), '{"name":"app","type":"module"}');
			const toolbar = path.join(rootDir, 'node_modules', 'toolbar-fixture');
			fs.mkdirSync(toolbar, { recursive: true });
			const writeToolbar = (entry: string) => {
				fs.writeFileSync(
					path.join(toolbar, 'package.json'),
					JSON.stringify({ name: 'toolbar-fixture', version: '1.0.0', type: 'module', exports: entry }),
				);
				fs.writeFileSync(path.join(toolbar, entry), 'export const toolbar = true;');
			};
			writeToolbar('./index.js');
			const config = await finalizeEcoPagesConfig({ rootDir, devToolbar: { package: 'toolbar-fixture' } });
			const { manager } = await create(config);
			manager.setEnabled(true);
			assert.equal(await manager.ensureRuntimeReady(), true);
			const page = async () =>
				await (await manager.injectDevClientRuntimes(new Response('<html><head></head></html>'), 0)).text();
			const before = /src="([^"]*toolbar-fixture[^"]*)"/.exec(await page())?.[1];
			assert.ok(before);

			writeToolbar('./moved.js');
			manager.invalidateCompiledModules();

			const after = /src="([^"]*toolbar-fixture[^"]*)"/.exec(await page())?.[1];
			assert.ok(after);
			assert.notEqual(new URL(after, 'http://localhost').pathname, new URL(before, 'http://localhost').pathname);
			const persisted = path.join(config.absolutePaths.workDir, 'dev-vendor-entries.json');
			if (fs.existsSync(persisted)) assert.doesNotMatch(fs.readFileSync(persisted, 'utf8'), /toolbar-fixture/u);
		});

		test('drops a toolbar that fails after it built, without a build error on any page', async () => {
			const rootDir = createTempRoot('ecopages-hmr-contract-toolbar-late-failure');
			fs.writeFileSync(path.join(rootDir, 'package.json'), '{"name":"app","type":"module"}');
			const name = '@ecopages/nested-radiant';
			const modules = path.join(rootDir, 'node_modules');
			const packages: Array<[string, string, string]> = [
				[path.join(modules, name), name, 'export const copy = 1;'],
				[path.join(modules, 'toolbar-fixture', 'node_modules', name), name, 'export const copy = 2;'],
				[path.join(modules, 'toolbar-fixture'), 'toolbar-fixture', `export { copy } from '${name}';`],
				[path.join(modules, 'app-entry'), 'app-entry', `export { copy } from '${name}';`],
			];
			for (const [dir, packageName, source] of packages) {
				fs.mkdirSync(dir, { recursive: true });
				fs.writeFileSync(
					path.join(dir, 'package.json'),
					JSON.stringify({ name: packageName, version: '1.0.0', type: 'module', exports: './index.js' }),
				);
				fs.writeFileSync(path.join(dir, 'index.js'), source);
			}
			const importer = writeSourceFile(rootDir, 'src/components/app.ts', "export { copy } from 'app-entry';");
			const config = await finalizeEcoPagesConfig({ rootDir, devToolbar: { package: 'toolbar-fixture' } });
			const { manager, broadcasts } = await create(config);
			manager.setEnabled(true);
			assert.equal(await manager.ensureRuntimeReady(), true);
			const page = () => manager.injectDevClientRuntimes(new Response('<html><head></head></html>'), 0);
			const toolbarUrl = /src="([^"]*toolbar-fixture[^"]*)"/.exec(await (await page()).text())?.[1];
			assert.ok(toolbarUrl);

			const appUrl = await manager.resolveModuleUrl('app-entry', importer);

			const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
			const body = await (await page()).text();
			assert.doesNotMatch(body, /toolbar-fixture/);
			assert.match(body, /hmr-runtime\./);
			await page();
			assert.equal(errorSpy.mock.calls.filter((call) => /Dev Toolbar/.test(call.join(' '))).length, 1);
			const served = await manager.tryHandleDevClientRequest(new Request(`http://localhost${appUrl}`));
			assert.equal(served?.status, 200);
			const stale = await manager.tryHandleDevClientRequest(
				new Request(`http://localhost${toolbarUrl.split('?')[0]}`),
			);
			assert.equal(stale?.status, 500);
			const outdated = await manager.tryHandleDevClientRequest(new Request(`http://localhost${toolbarUrl}`));
			assert.equal(outdated?.status, 409);
			const sent: string[] = [];
			manager.greetClient({ send: (payload) => sent.push(payload) }, { build: null, change: null });
			assert.deepEqual(sent, []);
			assert.deepEqual(
				broadcasts.filter((event) => event.type === 'error'),
				[],
			);
		});
	});
});
