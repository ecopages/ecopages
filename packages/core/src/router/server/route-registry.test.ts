import fs from 'node:fs/promises';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, test, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { createFixtureAppConfig } from '../../../__fixtures__/app/test-app-config.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.js';
import { writeProductionRouteList } from '../../build/production-route-list.ts';
import { SourceKeys } from '../../utils/source-key.ts';
import { RouteRegistry, type RouteRegistryPageModuleAdapter, type TemplateRoute } from './route-registry.ts';
import { matchUrl } from './request-path.test-utils.ts';

const {
	templatesExt,
	absolutePaths: { pagesDir },
	...appConfig
} = await createFixtureAppConfig();

const createRegistry = (overrides?: Partial<ConstructorParameters<typeof RouteRegistry>[0]>) =>
	new RouteRegistry({
		pagesDir,
		appConfig: appConfig as EcoPagesAppConfig,
		origin: 'http://localhost:3000',
		templatesExt,
		buildMode: false,
		pageModuleAdapter: {
			loadPageModule: vi.fn(async () => ({})),
		},
		...overrides,
	});

describe('RouteRegistry', () => {
	test('discovers canonical template routes', async () => {
		const registry = createRegistry();

		await registry.init();

		expect(registry.templateRoutes.map((route) => route.pathname)).toEqual([
			'/',
			'/404',
			'/500',
			'/postcss-hmr',
			'/dynamic/[slug]',
			'/catch-all/[...path]',
		]);
	});

	test('answers whether a file is a Page by its route, not its folder', async () => {
		const registry = createRegistry();
		await registry.init();
		const [page] = registry.templateRoutes;

		expect(registry.isPageFile(page.filePath)).toBe(true);
		expect(registry.isPageFile(path.join(pagesDir, '..', 'layouts', 'base-layout.tsx'))).toBe(false);
	});

	test.each([
		['/products/[id]', '/products/123', { id: '123' }],
		['/products/[...id]', '/products/123/456/789', { id: ['123', '456', '789'] }],
		['/products/[id]', '/products/caf%C3%A9', { id: 'café' }],
	])('matches template route %p against request %p', async (pathname, requestPathname, expectedParams) => {
		const registry = createRegistry();
		await registry.init();

		(registry as unknown as { useTemplateRoutes(routes: TemplateRoute[]): void }).useTemplateRoutes([
			{
				pathname,
				kind: pathname.includes('[...') ? 'catch-all' : 'dynamic',
				role: 'page',
				filePath: '/pages/example.ts',
				paramNames: [],
			},
		]);

		const result = matchUrl(registry, `http://localhost:3000${requestPathname}`);

		expect(result?.params).toEqual(expectedParams);
		expect(result?.templateRoute.pathname).toBe(pathname);
		expect(result?.requestedPathname).toBe(new URL(`http://localhost:3000${requestPathname}`).pathname);
	});

	it('normalizes paths for routes discovered from page files', async () => {
		const pagesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-pages-'));
		try {
			await fs.writeFile(path.join(pagesDir, 'about.ts'), '');
			const registry = createRegistry({ pagesDir, templatesExt: ['.ts'] });
			await registry.init();

			for (const pathname of ['/about', '/about/', '/about//', 'about']) {
				const result = matchUrl(registry, new URL(pathname, 'http://localhost:3000').href);
				expect(result?.requestedPathname).toBe('/about');
				expect(result?.templateRoute.pathname).toBe('/about');
			}
		} finally {
			await fs.rm(pagesDir, { recursive: true, force: true });
		}
	});

	test('includes query parameters in match results', async () => {
		const registry = createRegistry();
		await registry.init();

		(registry as unknown as { useTemplateRoutes(routes: TemplateRoute[]): void }).useTemplateRoutes([
			{ pathname: '/page', kind: 'exact', role: 'page', filePath: '/pages/page.ts', paramNames: [] },
		]);

		const result = matchUrl(registry, 'http://localhost:3000/page?sort=asc&page=2');

		expect(result?.query).toEqual({ sort: 'asc', page: '2' });
		expect(matchUrl(registry, 'http://localhost:3000/page?tag=first&tag=second')?.query).toEqual({
			tag: ['first', 'second'],
		});
	});

	test('prefers exact routes over dynamic routes', async () => {
		const registry = createRegistry();
		await registry.init();

		(registry as unknown as { useTemplateRoutes(routes: TemplateRoute[]): void }).useTemplateRoutes([
			{
				pathname: '/blog/latest',
				kind: 'exact',
				role: 'page',
				filePath: '/pages/blog/latest.ts',
				paramNames: [],
			},
			{
				pathname: '/blog/[slug]',
				kind: 'dynamic',
				role: 'page',
				filePath: '/pages/blog/[slug].ts',
				paramNames: ['slug'],
			},
		]);

		const result = matchUrl(registry, 'http://localhost:3000/blog/latest');

		expect(result?.templateRoute.kind).toBe('exact');
	});

	describe('dynamic route order', () => {
		const discoverInBothOrders = async (files: string[], assert: (registry: RouteRegistry) => void) => {
			const pagesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-pages-'));
			try {
				for (const file of files) {
					const filePath = path.join(pagesDir, file);
					await fs.mkdir(path.dirname(filePath), { recursive: true });
					await fs.writeFile(filePath, '');
				}

				const discoveredFiles = await fileSystem.glob(['**/*.ts'], { cwd: pagesDir });
				for (const fileOrder of [discoveredFiles, [...discoveredFiles].reverse()]) {
					const globSpy = vi.spyOn(fileSystem, 'glob').mockResolvedValue(fileOrder);
					try {
						const registry = createRegistry({ pagesDir, templatesExt: ['.ts'] });
						await registry.init();
						assert(registry);
					} finally {
						globSpy.mockRestore();
					}
				}
			} finally {
				await fs.rm(pagesDir, { recursive: true, force: true });
			}
		};

		test('prefers a literal segment over a parameter segment', async () => {
			await discoverInBothOrders(['api/[id].ts', '[section]/[slug].ts'], (registry) => {
				const literal = matchUrl(registry, 'http://localhost:3000/api/5');
				expect(literal?.templateRoute.pathname).toBe('/api/[id]');
				expect(literal?.params).toEqual({ id: '5' });

				const parameter = matchUrl(registry, 'http://localhost:3000/blog/5');
				expect(parameter?.templateRoute.pathname).toBe('/[section]/[slug]');
				expect(parameter?.params).toEqual({ section: 'blog', slug: '5' });
			});
		});

		test('orders dynamic routes of the same shape by pathname', async () => {
			await discoverInBothOrders(['news/[id].ts', 'blog/[slug].ts'], (registry) => {
				expect(registry.templateRoutes.map((route) => route.pathname)).toEqual(['/blog/[slug]', '/news/[id]']);
			});
		});
	});

	test('prefers the most specific catch-all when several match one request', async () => {
		const pagesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-pages-'));
		const files = [
			'docs/[...slug].ts',
			'docs/forms-react/[...slug].ts',
			'docs/[section]/[...slug].ts',
			'docs/[section]/forms/[...slug].ts',
			'docs/guides/[...slug].ts',
			'docs/x/[...slug].ts',
			'docs/exact.ts',
			'docs/[slug].ts',
		];

		try {
			for (const file of files) {
				const filePath = path.join(pagesDir, file);
				await fs.mkdir(path.dirname(filePath), { recursive: true });
				await fs.writeFile(filePath, '');
			}

			const discoveredFiles = await fileSystem.glob(['**/*.ts'], { cwd: pagesDir });
			for (const fileOrder of [discoveredFiles, [...discoveredFiles].reverse()]) {
				const globSpy = vi.spyOn(fileSystem, 'glob').mockResolvedValue(fileOrder);
				try {
					const discovered = createRegistry({ pagesDir, templatesExt: ['.ts'] });
					await discovered.init();

					const scoped = matchUrl(discovered, 'http://localhost:3000/docs/forms-react/getting-started');
					expect(scoped?.templateRoute.pathname).toBe('/docs/forms-react/[...slug]');
					expect(scoped?.params).toEqual({ slug: ['getting-started'] });

					const dynamicPrefix = matchUrl(discovered, 'http://localhost:3000/docs/forms/getting-started');
					expect(dynamicPrefix?.templateRoute.pathname).toBe('/docs/[section]/[...slug]');
					expect(dynamicPrefix?.params).toEqual({ section: 'forms', slug: ['getting-started'] });

					const staticPrefix = matchUrl(discovered, 'http://localhost:3000/docs/x/getting-started');
					expect(staticPrefix?.templateRoute.pathname).toBe('/docs/x/[...slug]');

					const earlierStaticPrefix = matchUrl(
						discovered,
						'http://localhost:3000/docs/guides/forms/getting-started',
					);
					expect(earlierStaticPrefix?.templateRoute.pathname).toBe('/docs/guides/[...slug]');

					expect(matchUrl(discovered, 'http://localhost:3000/docs/exact')?.templateRoute.pathname).toBe(
						'/docs/exact',
					);
					expect(matchUrl(discovered, 'http://localhost:3000/docs/validation')?.templateRoute.pathname).toBe(
						'/docs/[slug]',
					);
				} finally {
					globSpy.mockRestore();
				}
			}

			const genericPagesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-pages-'));
			try {
				for (const file of files.slice(0, 2)) {
					const filePath = path.join(genericPagesDir, file);
					await fs.mkdir(path.dirname(filePath), { recursive: true });
					await fs.writeFile(filePath, '');
				}

				const genericRegistry = createRegistry({ pagesDir: genericPagesDir, templatesExt: ['.ts'] });
				await genericRegistry.init();
				const generic = matchUrl(genericRegistry, 'http://localhost:3000/docs/validation');
				expect(generic?.templateRoute.pathname).toBe('/docs/[...slug]');
				const general = matchUrl(genericRegistry, 'http://localhost:3000/docs/forms/validation');
				expect(general?.templateRoute.pathname).toBe('/docs/[...slug]');
			} finally {
				await fs.rm(genericPagesDir, { recursive: true, force: true });
			}
		} finally {
			await fs.rm(pagesDir, { recursive: true, force: true });
		}
	});

	describe('a folder link under the pages directory', () => {
		const createApp = async () => {
			const rootDir = path.fromNative(
				await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-links-'))),
			);
			const appPagesDir = path.join(rootDir, 'src/pages');
			await fs.mkdir(appPagesDir, { recursive: true });
			await fs.mkdir(path.join(rootDir, 'src/shared/docs'), { recursive: true });
			await fs.writeFile(path.join(appPagesDir, 'index.html'), '');
			await fs.writeFile(path.join(rootDir, 'src/shared/docs/intro.html'), '');
			const registry = () =>
				createRegistry({
					pagesDir: appPagesDir,
					templatesExt: ['.html'],
					appConfig: { ...appConfig, rootDir } as EcoPagesAppConfig,
				});
			return { rootDir, appPagesDir, registry };
		};
		const removed: string[] = [];
		afterEach(async () => {
			for (const dir of removed.splice(0)) await fs.rm(dir, { recursive: true, force: true });
		});

		test('routes the files of a linked folder inside the workspace under the link path', async () => {
			const { rootDir, appPagesDir, registry } = await createApp();
			removed.push(rootDir);
			await fs.symlink('../shared/docs', path.join(appPagesDir, 'guide'));
			const routes = registry();
			await routes.init();

			expect(routes.templateRoutes.map((route) => [route.pathname, route.filePath])).toEqual([
				['/', path.join(appPagesDir, 'index.html')],
				['/guide/intro', path.join(appPagesDir, 'guide/intro.html')],
			]);
		});

		test('owns the files of a linked folder by their real path, and asks the watcher to watch that folder', async () => {
			const { rootDir, appPagesDir } = await createApp();
			removed.push(rootDir);
			const target = path.join(rootDir, 'docs-elsewhere');
			await fs.mkdir(target);
			await fs.writeFile(path.join(target, 'setup.html'), '');
			await fs.symlink('../../docs-elsewhere', path.join(appPagesDir, 'guide'));
			const config = await createFixtureAppConfig();
			const routes = createRegistry({
				pagesDir: appPagesDir,
				templatesExt: ['.html'],
				appConfig: { ...config, rootDir } as EcoPagesAppConfig,
			});
			await routes.init();

			expect(routes.containsRouteSource(path.join(target, 'added.html'))).toBe(true);
			expect(routes.containsRouteSource(path.join(appPagesDir, 'index.html'))).toBe(true);
			expect(routes.containsRouteSource(path.join(rootDir, 'src/shared/docs/intro.html'))).toBe(false);
			expect(routes.routePathsOf(path.join(target, 'added.html'))).toEqual([
				path.join(appPagesDir, 'guide/added.html'),
			]);
			expect(routes.routePathsOf(path.join(appPagesDir, 'index.html'))).toEqual([]);
			expect(config.appRuntime?.build?.buildInputIndex.recordedWatchPaths()).toContain(target);
		});

		test('owns an empty linked folder, so the first Page added to it becomes a route', async () => {
			const { rootDir, appPagesDir } = await createApp();
			removed.push(rootDir);
			const target = path.join(rootDir, 'docs-elsewhere');
			await fs.mkdir(path.join(target, 'empty-section'), { recursive: true });
			await fs.symlink('../../docs-elsewhere', path.join(appPagesDir, 'guide'));
			const config = await createFixtureAppConfig();
			const routes = createRegistry({
				pagesDir: appPagesDir,
				templatesExt: ['.html'],
				appConfig: { ...config, rootDir } as EcoPagesAppConfig,
			});
			await routes.init();

			expect(routes.containsRouteSource(path.join(target, 'intro.html'))).toBe(true);
			expect(routes.routePathsOf(path.join(target, 'intro.html'))).toEqual([
				path.join(appPagesDir, 'guide/intro.html'),
			]);
			expect(config.appRuntime?.build?.buildInputIndex.recordedWatchPaths()).toContain(target);

			await fs.writeFile(path.join(target, 'intro.html'), '');
			await routes.reload();

			expect(routes.templateRoutes.map((route) => route.pathname)).toContain('/guide/intro');
		});

		test('rejects two links to one folder, naming both routes of each file', async () => {
			const { rootDir, appPagesDir, registry } = await createApp();
			removed.push(rootDir);
			await fs.symlink('../shared/docs', path.join(appPagesDir, 'guide'));
			await fs.symlink('../shared/docs', path.join(appPagesDir, 'manual'));

			await expect(registry().init()).rejects.toThrow(
				`${path.join(appPagesDir, 'guide/intro.html')} and ${path.join(appPagesDir, 'manual/intro.html')} are one file, ${path.join(rootDir, 'src/shared/docs/intro.html')}, reached through links, so it would serve both "/guide/intro" and "/manual/intro". Keep one link.`,
			);
		});

		test('rejects a link back to a folder it is inside', async () => {
			const { rootDir, appPagesDir, registry } = await createApp();
			removed.push(rootDir);
			await fs.symlink('..', path.join(appPagesDir, 'loop'));

			await expect(registry().init()).rejects.toThrow(
				`${path.join(appPagesDir, 'loop/pages')} leads back to ${appPagesDir}, a folder the glob is already inside`,
			);
		});

		test('rejects a link to a folder outside the workspace, naming the workspace root', async () => {
			const { rootDir, appPagesDir, registry } = await createApp();
			const outside = path.fromNative(
				await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-outside-'))),
			);
			removed.push(rootDir, outside);
			await fs.writeFile(path.join(outside, 'external.html'), '');
			await fs.symlink(outside, path.join(appPagesDir, 'external'));

			await expect(registry().init()).rejects.toThrow(
				`${path.join(appPagesDir, 'external')} leads to ${outside}, outside the workspace root ${rootDir}`,
			);
		});

		test('skips a private folder that links outside the workspace, as it skips any private path', async () => {
			const { rootDir, appPagesDir, registry } = await createApp();
			const outside = path.fromNative(
				await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-outside-'))),
			);
			removed.push(rootDir, outside);
			await fs.writeFile(path.join(outside, 'card.html'), '');
			await fs.symlink(outside, path.join(appPagesDir, '_partials'));
			const routes = registry();

			await routes.init();

			expect(routes.templateRoutes.map((route) => route.pathname)).not.toContain('/_partials/card');
		});

		test('rejects a link to an empty folder outside the workspace before it watches that folder', async () => {
			const { rootDir, appPagesDir } = await createApp();
			const outside = path.fromNative(
				await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-outside-'))),
			);
			removed.push(rootDir, outside);
			await fs.symlink(outside, path.join(appPagesDir, 'external'));
			const config = await createFixtureAppConfig();
			const routes = createRegistry({
				pagesDir: appPagesDir,
				templatesExt: ['.html'],
				appConfig: { ...config, rootDir } as EcoPagesAppConfig,
			});

			await expect(routes.init()).rejects.toThrow(
				`${path.join(appPagesDir, 'external')} leads to ${outside}, outside the workspace root ${rootDir}`,
			);
			expect(config.appRuntime?.build?.buildInputIndex.recordedWatchPaths()).not.toContain(outside);
		});
	});

	test('rejects two Page files that define the same route', async () => {
		const pagesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-pages-'));
		try {
			await fs.mkdir(path.join(pagesDir, 'about'));
			await fs.writeFile(path.join(pagesDir, 'about.html'), '');
			await fs.writeFile(path.join(pagesDir, 'about', 'index.html'), '');

			await expect(createRegistry({ pagesDir, templatesExt: ['.html'] }).init()).rejects.toThrow(
				'both define the route "/about"',
			);
		} finally {
			await fs.rm(pagesDir, { recursive: true, force: true });
		}
	});

	test.each(['[slug].html', '[...slug].html', 'blog/[slug]/index.html'])(
		'rejects %p for an Integration without route params, and accepts it for one with them',
		async (file) => {
			const pagesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-pages-'));
			try {
				await fs.mkdir(path.dirname(path.join(pagesDir, file)), { recursive: true });
				await fs.writeFile(path.join(pagesDir, file), '');
				const withIntegration = (integration: object) =>
					createRegistry({
						pagesDir,
						templatesExt: ['.html'],
						appConfig: { ...appConfig, integrations: [integration] } as EcoPagesAppConfig,
					});

				await expect(createRegistry({ pagesDir, templatesExt: ['.html'] }).init()).rejects.toThrow(
					'.html Pages cannot receive Params',
				);
				await expect(
					withIntegration({ name: 'templates', extensions: ['.html'], acceptsParams: false }).init(),
				).rejects.toThrow('.html Pages cannot receive Params');

				const userOwned = withIntegration({ name: 'custom-html', extensions: ['.html'], acceptsParams: true });
				await userOwned.init();
				expect(userOwned.templateRoutes).toHaveLength(1);
			} finally {
				await fs.rm(pagesDir, { recursive: true, force: true });
			}
		},
	);

	test('strips the longest template extension the file ends with, regardless of registration order', async () => {
		const globSpy = vi
			.spyOn(fileSystem, 'glob')
			.mockResolvedValue(['about.kita.tsx', 'notes.mdx', 'my.html-tips.html', 'v1.2.html']);
		try {
			const registry = createRegistry({ templatesExt: ['.tsx', '.kita.tsx', '.md', '.mdx', '.html'] });
			await registry.init();

			expect(registry.templateRoutes.map((route) => route.pathname).sort()).toEqual([
				'/about',
				'/my.html-tips',
				'/notes',
				'/v1.2',
			]);
		} finally {
			globSpy.mockRestore();
		}
	});

	test('classifies routes by their path inside the pages directory', async () => {
		const projectDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eco-[client]-'));
		const pagesDir = path.join(projectDir, 'pages');
		try {
			await fs.mkdir(pagesDir);
			await fs.writeFile(path.join(pagesDir, 'about.html'), '');
			const registry = createRegistry({ pagesDir, templatesExt: ['.html'] });
			await registry.init();

			expect(registry.templateRoutes.map((route) => route.kind)).toEqual(['exact']);
		} finally {
			await fs.rm(projectDir, { recursive: true, force: true });
		}
	});

	test('keeps one route when overlapping extension globs return the same file twice', async () => {
		const globSpy = vi.spyOn(fileSystem, 'glob').mockResolvedValue(['about.kita.tsx', 'about.kita.tsx']);
		try {
			const registry = createRegistry({ templatesExt: ['.kita.tsx', '.tsx'] });
			await registry.init();

			expect(registry.templateRoutes.map((route) => route.pathname)).toEqual(['/about']);
		} finally {
			globSpy.mockRestore();
		}
	});

	test('fires reload listeners after reload', async () => {
		const registry = createRegistry();
		const listener = vi.fn();

		registry.onReload(listener);
		await registry.reload();

		expect(listener).toHaveBeenCalledTimes(1);
	});

	test('fails the build when a Page lists a path another route ranks above it for, naming both files', async () => {
		const pagesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-pages-'));
		onTestFinished(() => fs.rm(pagesDir, { recursive: true, force: true }));
		for (const file of ['about.tsx', 'blog/[slug].tsx', '[...slug]/index.tsx']) {
			await fs.mkdir(path.dirname(path.join(pagesDir, file)), { recursive: true });
			await fs.writeFile(path.join(pagesDir, file), '');
		}
		const listed = (slugs: string[][]) =>
			createRegistry({
				pagesDir,
				templatesExt: ['.tsx'],
				buildMode: true,
				pageModuleAdapter: {
					loadPageModule: vi.fn(async (filePath: string) =>
						filePath.endsWith(path.join('[...slug]', 'index.tsx'))
							? { paths: async () => slugs.map((slug) => ({ params: { slug } })) }
							: { paths: async () => [{ params: { slug: 'hello' } }] },
					),
				},
			});

		const owned = listed([['guides', 'intro'], ['blog']]);
		await owned.init();
		expect(
			(await owned.listStaticPathExpansions({ runtimeOrigin: 'http://localhost:3000' })).map((e) => e.pathname),
		).toEqual(['/blog/hello', '/guides/intro', '/blog']);

		for (const [slug, owner] of [
			[['about'], 'about.tsx'],
			[['blog', 'hello'], path.join('blog', '[slug].tsx')],
		] as const) {
			const registry = listed([['guides', 'intro'], [...slug]]);
			await registry.init();
			await expect(registry.listStaticPathExpansions({ runtimeOrigin: 'http://localhost:3000' })).rejects.toThrow(
				`${path.join(pagesDir, '[...slug]', 'index.tsx')}: "paths" lists "/${slug.join('/')}", which ${path.join(pagesDir, owner)} serves.`,
			);
		}
	});

	describe('Params of a listed path', () => {
		const origin = 'http://localhost:3000';

		const listing = async (file: string, hook: { cache?: 'dynamic'; paths: () => Promise<{ params: any }[]> }) => {
			const pagesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-pages-'));
			onTestFinished(() => fs.rm(pagesDir, { recursive: true, force: true }));
			await fs.mkdir(path.dirname(path.join(pagesDir, file)), { recursive: true });
			await fs.writeFile(path.join(pagesDir, file), '');
			const registry = createRegistry({
				pagesDir,
				templatesExt: ['.tsx'],
				buildMode: true,
				pageModuleAdapter: { loadPageModule: vi.fn(async () => hook) },
			});
			await registry.init();
			return registry;
		};

		test.each([
			{ name: 'a string with slashes', listed: 'guides/intro' },
			{ name: 'an array of segments', listed: ['guides', 'intro'] },
			{ name: 'an array with a slash-containing element', listed: ['guides/intro'] },
		])(
			'renders a catch-all Page listed as $name with the Params a request for its path gets',
			async ({ listed }) => {
				const registry = await listing('docs/[...slug].tsx', {
					paths: async () => [{ params: { slug: listed } }],
				});

				const [expansion] = await registry.listStaticPathExpansions({ runtimeOrigin: origin });
				const [route] = await registry.listStaticGenerationRoutes({ runtimeOrigin: origin });

				expect(expansion?.pathname).toBe('/docs/guides/intro');
				const requested = matchUrl(registry, `${origin}${expansion!.pathname}`)?.params;
				expect(requested).toEqual({ slug: ['guides', 'intro'] });
				expect(expansion?.params).toEqual(requested);
				expect(route?.params).toEqual(requested);
			},
		);

		test('gives a Dynamic Page the matched Params too', async () => {
			const registry = await listing('docs/[...slug].tsx', {
				cache: 'dynamic',
				paths: async () => [{ params: { slug: 'guides/intro' } }],
			});

			const [expansion] = await registry.listDynamicPagePathExpansions({ runtimeOrigin: origin });

			expect(expansion?.params).toEqual(matchUrl(registry, `${origin}/docs/guides/intro`)?.params);
			expect(expansion?.params).toEqual({ slug: ['guides', 'intro'] });
		});

		test('gives a Param listed with its decoded value, such as a suffixed or encoded one, as a request gets it', async () => {
			const registry = await listing('blog/[slug].md.tsx', {
				paths: async () => [{ params: { slug: 'café 100%' } }],
			});

			const [expansion] = await registry.listStaticPathExpansions({ runtimeOrigin: origin });

			expect(expansion?.params).toEqual(matchUrl(registry, `${origin}${expansion!.pathname}`)?.params);
			expect(expansion?.params).toEqual({ slug: 'café 100%' });
		});

		test('fails a Page that lists a path no route serves, naming the route file', async () => {
			const registry = await listing('docs/[...slug].tsx', {
				paths: async () => [{ params: { slug: ['guides', 'style.css'] } }],
			});

			await expect(registry.listStaticPathExpansions({ runtimeOrigin: origin })).rejects.toThrow(
				/docs\/\[\.\.\.slug\]\.tsx: "paths" lists "\/docs\/guides\/style\.css", which no Page route serves/,
			);
		});
	});

	test('fails a Page whose paths list a dot segment or a separator inside a segment, which would resolve to another path', async () => {
		const pagesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-pages-'));
		onTestFinished(() => fs.rm(pagesDir, { recursive: true, force: true }));
		for (const file of ['about.tsx', '[...slug]/index.tsx']) {
			await fs.mkdir(path.dirname(path.join(pagesDir, file)), { recursive: true });
			await fs.writeFile(path.join(pagesDir, file), '');
		}

		for (const slug of [['.', 'about'], ['guides', '..', 'about'], ['guides\\..\\about']]) {
			const registry = createRegistry({
				pagesDir,
				templatesExt: ['.tsx'],
				buildMode: true,
				pageModuleAdapter: {
					loadPageModule: vi.fn(async (filePath: string) =>
						filePath.endsWith(path.join('[...slug]', 'index.tsx'))
							? { paths: async () => [{ params: { slug } }] }
							: {},
					),
				},
			});
			await registry.init();
			await expect(registry.listStaticPathExpansions({ runtimeOrigin: 'http://localhost:3000' })).rejects.toThrow(
				`${path.join(pagesDir, '[...slug]', 'index.tsx')}: "paths" lists "/${slug.map(encodeURIComponent).join('/')}", which has a "." or ".." segment or a segment with a slash or a backslash.`,
			);
		}
	});

	test('fails a Dynamic Page whose paths list a path another route ranks above it for', async () => {
		const pagesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-pages-'));
		onTestFinished(() => fs.rm(pagesDir, { recursive: true, force: true }));
		for (const file of ['about.tsx', '[...slug]/index.tsx']) {
			await fs.mkdir(path.dirname(path.join(pagesDir, file)), { recursive: true });
			await fs.writeFile(path.join(pagesDir, file), '');
		}
		const registry = createRegistry({
			pagesDir,
			templatesExt: ['.tsx'],
			buildMode: true,
			pageModuleAdapter: {
				loadPageModule: vi.fn(async (filePath: string) =>
					filePath.endsWith(path.join('[...slug]', 'index.tsx'))
						? { cache: 'dynamic' as const, paths: async () => [{ params: { slug: ['about'] } }] }
						: {},
				),
			},
		});
		await registry.init();

		await expect(
			registry.listDynamicPagePathExpansions({ runtimeOrigin: 'http://localhost:3000' }),
		).rejects.toThrow(
			`${path.join(pagesDir, '[...slug]', 'index.tsx')}: "paths" lists "/about", which ${path.join(pagesDir, 'about.tsx')} serves.`,
		);
	});

	test('lists static path expansions lazily through the page module adapter', async () => {
		const pageModuleAdapter: RouteRegistryPageModuleAdapter = {
			loadPageModule: vi.fn(async () => ({
				paths: async () => [{ params: { slug: 'hello-world' } }],
			})),
		};

		const registry = createRegistry({ pageModuleAdapter, buildMode: true });
		await registry.init();

		(registry as unknown as { useTemplateRoutes(routes: TemplateRoute[]): void }).useTemplateRoutes([
			{
				pathname: '/blog/[slug]',
				kind: 'dynamic',
				role: 'page',
				filePath: '/pages/blog/[slug].ts',
				paramNames: ['slug'],
			},
		]);

		const expansions = await registry.listStaticPathExpansions({ runtimeOrigin: 'http://localhost:3000' });

		expect(expansions).toEqual([
			{
				pathname: '/blog/hello-world',
				templateRoute: {
					pathname: '/blog/[slug]',
					kind: 'dynamic',
					role: 'page',
					filePath: '/pages/blog/[slug].ts',
					paramNames: ['slug'],
				},
				params: { slug: 'hello-world' },
			},
		]);
		expect(pageModuleAdapter.loadPageModule).toHaveBeenCalledWith('/pages/blog/[slug].ts');
		await expect(
			registry.listDynamicPagePathExpansions({ runtimeOrigin: 'http://localhost:3000' }),
		).resolves.toEqual([]);
	});

	test('expands a static dynamic route that has paths and no props hook', async () => {
		const pageModuleAdapter: RouteRegistryPageModuleAdapter = {
			loadPageModule: vi.fn(async () => ({ paths: async () => [{ params: { slug: 'hello-world' } }] })),
		};
		const registry = createRegistry({ pageModuleAdapter, buildMode: true });
		await registry.init();
		(registry as unknown as { useTemplateRoutes(routes: TemplateRoute[]): void }).useTemplateRoutes([
			{
				pathname: '/blog/[slug]',
				kind: 'dynamic',
				role: 'page',
				filePath: '/pages/blog/[slug].ts',
				paramNames: ['slug'],
			},
		]);

		const expansions = await registry.listStaticPathExpansions({ runtimeOrigin: 'http://localhost:3000' });

		expect(expansions.map((expansion) => expansion.pathname)).toEqual(['/blog/hello-world']);
	});

	test('fails a build when a static dynamic route has no paths', async () => {
		const pageModuleAdapter: RouteRegistryPageModuleAdapter = {
			loadPageModule: vi.fn(async () => ({})),
		};
		const registry = createRegistry({ pageModuleAdapter, buildMode: true });
		await registry.init();
		(registry as unknown as { useTemplateRoutes(routes: TemplateRoute[]): void }).useTemplateRoutes([
			{
				pathname: '/blog/[slug]',
				kind: 'dynamic',
				role: 'page',
				filePath: '/pages/blog/[slug].ts',
				paramNames: ['slug'],
			},
		]);

		await expect(registry.listStaticPathExpansions({ runtimeOrigin: 'http://localhost:3000' })).rejects.toThrow(
			'Missing paths in /pages/blog/[slug].ts',
		);
	});

	test('builds a dynamic-route Page with cache dynamic without paths', async () => {
		const pageModuleAdapter: RouteRegistryPageModuleAdapter = {
			loadPageModule: vi.fn(async () => ({ cache: 'dynamic' })),
		};

		const registry = createRegistry({ pageModuleAdapter, buildMode: true });
		await registry.init();

		(registry as unknown as { useTemplateRoutes(routes: TemplateRoute[]): void }).useTemplateRoutes([
			{
				pathname: '/admin/posts/[id]',
				kind: 'dynamic',
				role: 'page',
				filePath: '/pages/admin/posts/[id].ts',
				paramNames: ['id'],
			},
		]);

		await expect(registry.listStaticPathExpansions({ runtimeOrigin: 'http://localhost:3000' })).resolves.toEqual(
			[],
		);
		await expect(
			registry.listDynamicPagePathExpansions({ runtimeOrigin: 'http://localhost:3000' }),
		).resolves.toEqual([]);
	});

	test('lists Dynamic Page paths for browser graph planning without treating them as Static Path Expansions', async () => {
		const pageModuleAdapter: RouteRegistryPageModuleAdapter = {
			loadPageModule: vi.fn(async () => ({
				cache: 'dynamic',
				paths: async () => [{ params: { slug: 'plain' } }, { params: { slug: 'chart' } }],
			})),
		};

		const registry = createRegistry({ pageModuleAdapter, buildMode: true });
		await registry.init();

		(registry as unknown as { useTemplateRoutes(routes: TemplateRoute[]): void }).useTemplateRoutes([
			{
				pathname: '/posts/[slug]',
				kind: 'dynamic',
				role: 'page',
				filePath: '/pages/posts/[slug].ts',
				paramNames: ['slug'],
			},
		]);

		await expect(registry.listStaticPathExpansions({ runtimeOrigin: 'http://localhost:3000' })).resolves.toEqual(
			[],
		);
		await expect(
			registry.listDynamicPagePathExpansions({ runtimeOrigin: 'http://localhost:3000' }),
		).resolves.toEqual([
			{
				pathname: '/posts/plain',
				templateRoute: {
					pathname: '/posts/[slug]',
					kind: 'dynamic',
					role: 'page',
					filePath: '/pages/posts/[slug].ts',
					paramNames: ['slug'],
				},
				params: { slug: 'plain' },
			},
			{
				pathname: '/posts/chart',
				templateRoute: {
					pathname: '/posts/[slug]',
					kind: 'dynamic',
					role: 'page',
					filePath: '/pages/posts/[slug].ts',
					paramNames: ['slug'],
				},
				params: { slug: 'chart' },
			},
		]);
	});

	test('lists static-generation routes through one registry seam', async () => {
		const pageModuleAdapter: RouteRegistryPageModuleAdapter = {
			loadPageModule: vi.fn(async () => ({
				paths: async () => [{ params: { slug: 'hello-world' } }],
			})),
		};

		const registry = createRegistry({ pageModuleAdapter, buildMode: true });
		await registry.init();

		(registry as unknown as { useTemplateRoutes(routes: TemplateRoute[]): void }).useTemplateRoutes([
			{ pathname: '/', kind: 'exact', role: 'page', filePath: '/pages/index.ts', paramNames: [] },
			{
				pathname: '/blog/[slug]',
				kind: 'dynamic',
				role: 'page',
				filePath: '/pages/blog/[slug].ts',
				paramNames: ['slug'],
			},
		]);

		const routes = await registry.listStaticGenerationRoutes({ runtimeOrigin: 'http://localhost:3000' });

		expect(routes).toEqual([
			{
				requestUrl: 'http://localhost:3000/',
				pathname: '/',
				templateRoute: {
					pathname: '/',
					kind: 'exact',
					role: 'page',
					filePath: '/pages/index.ts',
					paramNames: [],
				},
				params: {},
			},
			{
				requestUrl: 'http://localhost:3000/blog/hello-world/',
				pathname: '/blog/hello-world',
				templateRoute: {
					pathname: '/blog/[slug]',
					kind: 'dynamic',
					role: 'page',
					filePath: '/pages/blog/[slug].ts',
					paramNames: ['slug'],
				},
				params: { slug: 'hello-world' },
			},
		]);
	});

	test('renders each static-generation route on its public URL under the Base Path', async () => {
		const sitePagesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-base-path-'));
		onTestFinished(() => fs.rm(sitePagesDir, { recursive: true, force: true }));
		await fs.writeFile(path.join(sitePagesDir, 'index.tsx'), '');
		await fs.writeFile(path.join(sitePagesDir, 'about.tsx'), '');
		const registry = createRegistry({
			pagesDir: sitePagesDir,
			templatesExt: ['.tsx'],
			appConfig: { ...appConfig, basePath: '/sub' } as EcoPagesAppConfig,
			buildMode: true,
		});
		await registry.init();

		const routes = await registry.listStaticGenerationRoutes({ runtimeOrigin: 'http://localhost:3000' });

		expect(routes.map(({ pathname, requestUrl }) => [pathname, requestUrl])).toEqual([
			['/', 'http://localhost:3000/sub/'],
			['/about', 'http://localhost:3000/sub/about/'],
		]);
	});

	test('spells a Page path with its trailing slash, and leaves a literal extension and other roles alone', async () => {
		const sitePagesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-page-path-'));
		onTestFinished(() => fs.rm(sitePagesDir, { recursive: true, force: true }));
		await fs.mkdir(path.join(sitePagesDir, 'reports'), { recursive: true });
		await fs.mkdir(path.join(sitePagesDir, 'api'), { recursive: true });
		await fs.writeFile(path.join(sitePagesDir, 'index.tsx'), '');
		await fs.writeFile(path.join(sitePagesDir, 'about.tsx'), '');
		await fs.writeFile(path.join(sitePagesDir, 'reports', '[slug].xml.tsx'), '');
		await fs.writeFile(path.join(sitePagesDir, 'api', 'users.api.ts'), '');
		const registry = createRegistry({
			pagesDir: sitePagesDir,
			templatesExt: ['.tsx'],
			appConfig: appConfig as EcoPagesAppConfig,
			buildMode: true,
		});
		await registry.init();
		const pagePathOf = (url: string) => {
			const match = matchUrl(registry, `http://localhost${url}`);
			return match ? registry.pagePathOf(match.templateRoute, match.requestedPathname) : null;
		};

		expect(pagePathOf('/')).toBe('/');
		expect(pagePathOf('/about')).toBe('/about/');
		expect(pagePathOf('/about/')).toBe('/about/');
		expect(pagePathOf('/reports/q1.xml')).toBeUndefined();
		expect(pagePathOf('/api/users')).toBeUndefined();
	});

	describe('file roles', () => {
		let pagesDir: string;

		beforeEach(async () => {
			pagesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-roles-'));
		});

		afterEach(async () => {
			await fs.rm(pagesDir, { recursive: true, force: true });
		});

		const writePages = async (files: readonly string[]) => {
			for (const file of files) {
				const filePath = path.join(pagesDir, file);
				await fs.mkdir(path.dirname(filePath), { recursive: true });
				await fs.writeFile(filePath, '');
			}
		};

		test('keeps server modules, browser scripts and private files out of the routes', async () => {
			await writePages([
				'foo.tsx',
				'users.api.ts',
				'foo.server.tsx',
				'foo.script.tsx',
				'bar.script.ts',
				'baz.server.ts',
				'_foo.tsx',
				'_parts/foo.tsx',
				'blog/_card.tsx',
				'blog/post.tsx',
			]);
			const registry = createRegistry({ pagesDir, templatesExt: ['.tsx', '.ts'] });
			await registry.init();

			expect(registry.templateRoutes.map((route) => route.pathname).sort()).toEqual([
				'/blog/post',
				'/foo',
				'/users',
			]);
			expect(registry.templateRoutes.map((route) => route.role).sort()).toEqual(['endpoint', 'page', 'page']);
		});

		test.each(['card.server.kita.tsx', 'nav.script.lit.tsx', 'users.api.html', 'db.server.test.tsx'])(
			'fails the build for the misplaced role segment in %p, naming the file and the expected form',
			async (file) => {
				await writePages([file]);
				const registry = createRegistry({ pagesDir, templatesExt: ['.tsx', '.kita.tsx', '.lit.tsx', '.html'] });

				await expect(registry.init()).rejects.toThrow(
					`${path.join(pagesDir, file)}: the "${file.includes('server') ? 'server' : file.includes('script') ? 'script' : 'api'}" role segment must come directly before a script extension, as in <name>.api.<ts|tsx|js|jsx>, <name>.file.<ts|tsx|js|jsx>, <name>.server.<ts|tsx|js|jsx>, <name>.script.<ts|tsx|js|jsx>.`,
				);
			},
		);

		test.each([
			['llms.txt.file.ts', '/llms.txt', 'exact'],
			['feed.xml.file.js', '/feed.xml', 'exact'],
			['docs/index.json.file.ts', '/docs/index.json', 'exact'],
			['docs/[...slug].md.file.ts', '/docs/[...slug].md', 'catch-all'],
			['notes/[name].TXT.file.ts', '/notes/[name].TXT', 'dynamic'],
		])('routes the Generated File %p as %p, dropping the whole role suffix', async (file, pathname, kind) => {
			await writePages([file]);
			const registry = createRegistry({ pagesDir, templatesExt: ['.tsx', '.ts'] });
			await registry.init();

			expect(registry.templateRoutes).toEqual([
				expect.objectContaining({ pathname, kind, role: 'file', filePath: path.join(pagesDir, file) }),
			]);
		});

		test('routes Generated Files and Endpoints under .well-known, and no Page there or other dot folder', async () => {
			await writePages([
				'.well-known/agent-skills/index.json.file.ts',
				'.well-known/webfinger.api.ts',
				'.well-known/about.tsx',
				'.hidden/notes.txt.file.ts',
			]);
			const registry = createRegistry({ pagesDir, templatesExt: ['.tsx'] });
			await registry.init();

			expect(registry.templateRoutes.map(({ pathname, role }) => [pathname, role]).sort()).toEqual([
				['/.well-known/agent-skills/index.json', 'file'],
				['/.well-known/webfinger', 'endpoint'],
			]);
			expect(matchUrl(registry, 'http://localhost:3000/.well-known/agent-skills/index.json')).toMatchObject({
				templateRoute: { role: 'file' },
			});
		});

		test('lets a Generated File claim its extension against a Page of the same pattern', async () => {
			await writePages(['docs/[...slug].md.file.ts', 'docs/[...slug].tsx']);
			const registry = createRegistry({ pagesDir, templatesExt: ['.tsx'] });
			await registry.init();
			const match = (pathname: string) => matchUrl(registry, `http://localhost:3000${pathname}`);

			expect(match('/docs/core/routing.md')).toMatchObject({
				params: { slug: ['core', 'routing'] },
				templateRoute: { role: 'file' },
			});
			expect(match('/docs/core/routing')?.templateRoute.role).toBe('page');
		});

		test('ranks a catch-all Page and twin at the site root below every other route', async () => {
			await writePages([
				'index.tsx',
				'404.tsx',
				'about.tsx',
				'blog/[slug].tsx',
				'[...slug]/index.tsx',
				'[...slug].md.file.ts',
				'404.md.file.ts',
				'llms.txt.file.ts',
				'search-index.json.file.ts',
				'api/users.api.ts',
				'api/[...rest].api.ts',
				'.well-known/agent-skills/[...path].md.file.ts',
			]);
			const registry = createRegistry({ pagesDir, templatesExt: ['.tsx'] });
			await registry.init();
			const routeOf = (pathname: string) =>
				matchUrl(registry, `http://localhost:3000${pathname}`)?.templateRoute.pathname;

			expect(['/', '/404', '/about', '/blog/hello', '/api/users', '/api/v1/items'].map(routeOf)).toEqual([
				'/',
				'/404',
				'/about',
				'/blog/[slug]',
				'/api/users',
				'/api/[...rest]',
			]);
			expect(
				['/404.md', '/llms.txt', '/search-index.json', '/.well-known/agent-skills/s/SKILL.md'].map(routeOf),
			).toEqual(['/404.md', '/llms.txt', '/search-index.json', '/.well-known/agent-skills/[...path].md']);
			expect(['/guides', '/guides/intro', '/index', '/blog/a/b'].map(routeOf)).toEqual([
				'/[...slug]',
				'/[...slug]',
				'/[...slug]',
				'/[...slug]',
			]);
			expect(['/guides.md', '/guides/intro.md', '/about.md'].map(routeOf)).toEqual([
				'/[...slug].md',
				'/[...slug].md',
				'/[...slug].md',
			]);
			expect(['/.md', '/favicon.ico', '/assets/app.css'].map(routeOf)).toEqual([undefined, undefined, undefined]);
		});

		test.each([
			['llms.txt.file.tsx', '".file.tsx" is reserved. Rename it to end in .file.ts or .file.js.'],
			['feed.xml.file.jsx', '".file.jsx" is reserved. Rename it to end in .file.ts or .file.js.'],
			['notes.file.ts', 'a Generated File names the extension of the file it writes before ".file.ts"'],
			['docs/index.file.ts', 'a Generated File names the extension of the file it writes before ".file.ts"'],
			['notes/[name].file.ts', 'a Generated File names the extension of the file it writes before ".file.ts"'],
			[
				'data.bin.file.ts',
				'".bin" has no known content type, so a static host could not serve the file it writes.',
			],
		])('fails the build for the Generated File %p, naming it', async (file, message) => {
			await writePages([file]);
			const registry = createRegistry({ pagesDir, templatesExt: ['.tsx'] });

			await expect(registry.init()).rejects.toThrow(`${path.join(pagesDir, file)}: `);
			await expect(createRegistry({ pagesDir, templatesExt: ['.tsx'] }).init()).rejects.toThrow(message);
		});

		test('lets a private file keep any name', async () => {
			await writePages(['_card.server.kita.tsx']);
			const registry = createRegistry({ pagesDir, templatesExt: ['.tsx', '.kita.tsx'] });
			await registry.init();

			expect(registry.templateRoutes).toEqual([]);
		});
	});

	describe('endpoint files', () => {
		let pagesDir: string;

		beforeEach(async () => {
			pagesDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-pages-'));
		});

		afterEach(async () => {
			await fs.rm(pagesDir, { recursive: true, force: true });
		});

		const writePages = async (files: readonly string[]) => {
			for (const file of files) {
				const filePath = path.join(pagesDir, file);
				await fs.mkdir(path.dirname(filePath), { recursive: true });
				await fs.writeFile(filePath, '');
			}
		};

		test('discovers an endpoint file once, as an endpoint route, even when .ts is a template extension', async () => {
			await writePages(['api/users.api.ts']);
			const registry = createRegistry({ pagesDir, templatesExt: ['.ts'] });
			await registry.init();

			expect(registry.templateRoutes).toEqual([
				{
					pathname: '/api/users',
					kind: 'exact',
					role: 'endpoint',
					filePath: path.join(pagesDir, 'api/users.api.ts'),
					paramNames: [],
				},
			]);
			expect(matchUrl(registry, 'http://localhost:3000/api/users')?.templateRoute.role).toBe('endpoint');
			expect(matchUrl(registry, 'http://localhost:3000/api/users.api')).toBeNull();
		});

		test.each([['users.api.tsx'], ['users.api.js'], ['users.api.jsx']])(
			'discovers %p as the endpoint /users when .tsx and .ts are Page extensions',
			async (file) => {
				await writePages([file]);
				const registry = createRegistry({ pagesDir, templatesExt: ['.tsx', '.ts'] });
				await registry.init();

				expect(registry.templateRoutes).toEqual([
					{
						pathname: '/users',
						kind: 'exact',
						role: 'endpoint',
						filePath: path.join(pagesDir, file),
						paramNames: [],
					},
				]);
			},
		);

		describe.each([['.html'], ['.ts']])('with templatesExt %p', (templateExtension) => {
			test.each([
				['api/users/index.api.ts', '/api/users', 'exact', [], '/api/users', {}],
				['api/users/[id].api.ts', '/api/users/[id]', 'dynamic', ['id'], '/api/users/42', { id: '42' }],
				[
					'api/docs/[...slug].api.ts',
					'/api/docs/[...slug]',
					'catch-all',
					['slug'],
					'/api/docs/a/b',
					{ slug: ['a', 'b'] },
				],
				['newsletter/subscribe.api.ts', '/newsletter/subscribe', 'exact', [], '/newsletter/subscribe', {}],
			])('maps %p to the endpoint route %p', async (file, pathname, kind, paramNames, requestPath, params) => {
				await writePages([file]);
				const registry = createRegistry({ pagesDir, templatesExt: [templateExtension] });
				await registry.init();

				expect(registry.templateRoutes).toEqual([
					{ pathname, kind, role: 'endpoint', filePath: path.join(pagesDir, file), paramNames },
				]);
				const match = matchUrl(registry, `http://localhost:3000${requestPath}`);
				expect(match?.templateRoute.role).toBe('endpoint');
				expect(match?.params).toEqual(params);
			});
		});

		test('keeps a Page and an endpoint on different pathnames, with the endpoint in match priority', async () => {
			await writePages(['blog/[slug].tsx', 'blog/[slug]/comments.api.ts', '[...path].tsx', 'api/users.api.ts']);
			const registry = createRegistry({ pagesDir, templatesExt: ['.tsx'] });
			await registry.init();

			expect(registry.templateRoutes.map((route) => [route.pathname, route.role])).toEqual([
				['/api/users', 'endpoint'],
				['/blog/[slug]/comments', 'endpoint'],
				['/blog/[slug]', 'page'],
				['/[...path]', 'page'],
			]);
			expect(matchUrl(registry, 'http://localhost:3000/api/users')?.templateRoute.role).toBe('endpoint');
			expect(matchUrl(registry, 'http://localhost:3000/api/other')?.templateRoute.pathname).toBe('/[...path]');
		});

		test('serves a suffixed endpoint beside the Page of the same param, and a literal before both', async () => {
			await writePages([
				'products/[handle].tsx',
				'products/[handle].card.api.ts',
				'products/latest.card.api.ts',
				'products/[handle]/[variant].card.api.ts',
			]);
			const registry = createRegistry({ pagesDir, templatesExt: ['.tsx'] });
			await registry.init();

			const match = (pathname: string) => {
				const found = matchUrl(registry, `http://localhost:3000${pathname}`);
				return found && [found.templateRoute.pathname, found.params];
			};
			expect(match('/products/linen-shirt.card')).toEqual(['/products/[handle].card', { handle: 'linen-shirt' }]);
			expect(match('/products/linen-shirt')).toEqual(['/products/[handle]', { handle: 'linen-shirt' }]);
			expect(match('/products/latest.card')).toEqual(['/products/latest.card', {}]);
			expect(match('/products/a/b.card')).toEqual([
				'/products/[handle]/[variant].card',
				{ handle: 'a', variant: 'b' },
			]);
		});

		test.each([
			['users.tsx', 'users.api.ts', '.tsx', ['/users']],
			['users.ts', 'users.api.ts', '.ts', ['/users']],
			['index.tsx', 'index.api.ts', '.tsx', ['/']],
			['users.api.ts', 'users/index.api.ts', '.tsx', ['/users']],
			['users.api.ts', 'users.api.js', '.tsx', ['/users']],
			['blog/[slug].tsx', 'blog/[id].api.ts', '.tsx', ['/blog/[slug]', '/blog/[id]']],
			['x/[a].api.ts', 'x/[b].api.ts', '.tsx', ['/x/[a]', '/x/[b]']],
			['[slug].tsx', '[id].tsx', '.tsx', ['/[slug]', '/[id]']],
		])('rejects %p beside %p as one route', async (first, second, templateExtension, pathnames) => {
			await writePages([first, second]);

			const error = await createRegistry({ pagesDir, templatesExt: [templateExtension] })
				.init()
				.catch((reason: Error) => reason);

			expect(error).toBeInstanceOf(Error);
			const { message } = error as Error;
			expect(message).toContain(path.join(pagesDir, first));
			expect(message).toContain(path.join(pagesDir, second));
			expect(message).toContain('Keep one of them.');
			for (const pathname of pathnames) {
				expect(message).toContain(`"${pathname}"`);
			}
		});

		test('matches literal, suffixed catch-all, and ordinary routes without intercepting asset requests', async () => {
			await writePages(['feed.xml.api.ts', 'docs/[...slug].md.api.ts', 'docs/[...slug].tsx']);
			const registry = createRegistry({ pagesDir, templatesExt: ['.tsx'] });
			await registry.init();
			const match = (pathname: string) => matchUrl(registry, `http://localhost:3000${pathname}`);

			expect(match('/feed.xml')?.templateRoute.role).toBe('endpoint');
			expect(match('/docs/install/local.md')).toMatchObject({
				params: { slug: ['install', 'local'] },
				templateRoute: { pathname: '/docs/[...slug].md', role: 'endpoint' },
			});
			expect(match('/docs/install/local')?.templateRoute.role).toBe('page');
			expect(match('/docs/icon.svg')).toBeNull();
		});

		test('matches a Page named like an asset, and still skips a parameter for an asset request', async () => {
			await writePages(['node.js.tsx', 'docs/api.reference.tsx', '[slug].tsx']);
			const registry = createRegistry({ pagesDir, templatesExt: ['.tsx'] });
			await registry.init();
			const match = (pathname: string) => matchUrl(registry, `http://localhost:3000${pathname}`);

			expect(match('/node.js')?.templateRoute.pathname).toBe('/node.js');
			expect(match('/node.js/')?.templateRoute.pathname).toBe('/node.js');
			expect(match('/docs/api.reference')?.templateRoute.pathname).toBe('/docs/api.reference');
			expect(match('/other.js')).toBeNull();
			expect(registry.pagePathOf(match('/node.js')!.templateRoute, '/node.js')).toBe('/node.js/');
		});

		test('ranks a Page with a dotted name that is no asset by specificity, as any other route', async () => {
			await writePages(['docs/[slug].tsx', '[section]/api.reference.tsx']);
			const registry = createRegistry({ pagesDir, templatesExt: ['.tsx'] });
			await registry.init();
			const match = (pathname: string) => matchUrl(registry, `http://localhost:3000${pathname}`);

			expect(match('/docs/api.reference/')).toMatchObject({
				params: { slug: 'api.reference' },
				templateRoute: { pathname: '/docs/[slug]' },
			});
			expect(match('/guides/api.reference')?.templateRoute.pathname).toBe('/[section]/api.reference');
		});

		test('lets a Dynamic Page list a dotted name that is no asset when it ranks above the Page that spells it', async () => {
			await writePages(['docs/[slug].tsx', '[section]/api.reference.tsx']);
			const registry = createRegistry({
				pagesDir,
				templatesExt: ['.tsx'],
				buildMode: true,
				pageModuleAdapter: {
					loadPageModule: vi.fn(async (filePath: string) => ({
						paths: async () =>
							filePath.endsWith('[slug].tsx')
								? [{ params: { slug: 'api.reference' } }]
								: [{ params: { section: 'guides' } }],
					})),
				},
			});
			await registry.init();

			expect(
				(await registry.listStaticPathExpansions({ runtimeOrigin: 'http://localhost:3000' })).map(
					(expansion) => expansion.pathname,
				),
			).toEqual(['/docs/api.reference', '/guides/api.reference']);
		});

		test('names the Page and the public file that would hold one path of the output', async () => {
			const publicDir = fileSystem.mkdtemp(path.join(fileSystem.tempDir(), 'eco-public-'));
			try {
				await writePages(['node.js.tsx']);
				const asset = path.join(publicDir, 'node.js');
				fileSystem.write(asset, 'public script');
				const registry = createRegistry({
					pagesDir,
					templatesExt: ['.tsx'],
					appConfig: { ...appConfig, absolutePaths: { publicDir } } as EcoPagesAppConfig,
				});
				await expect(registry.init()).rejects.toThrow(
					`${path.join(pagesDir, 'node.js.tsx')} and ${asset} both claim "/node.js".`,
				);
			} finally {
				fileSystem.remove(publicDir);
			}
		});

		test.each([
			['.md', '/notes/install/local.md'],
			['', '/notes/install/local'],
		])('ranks overlapping routes with the one route order, with extension %p', async (extension, requestPath) => {
			await writePages([`[area]/[name]/[part]${extension}.api.ts`, `notes/install/[...slug]${extension}.api.ts`]);
			const registry = createRegistry({ pagesDir, templatesExt: ['.tsx'] });
			await registry.init();

			expect(matchUrl(registry, `http://localhost:3000${requestPath}`)?.templateRoute.pathname).toBe(
				`/[area]/[name]/[part]${extension}`,
			);
		});

		test('ranks routes that claim an extension left to right, as every other route', async () => {
			await writePages(['[area]/docs/install.md.api.ts', 'notes/[name]/[part].md.api.ts']);
			const registry = createRegistry({ pagesDir, templatesExt: ['.tsx'] });
			await registry.init();

			expect(matchUrl(registry, 'http://localhost:3000/notes/docs/install.md')?.templateRoute.pathname).toBe(
				'/notes/[name]/[part].md',
			);
		});

		test.each([false, true])(
			'names the file route and the public asset it would claim, and which to delete, in build mode %s',
			async (buildMode) => {
				const publicDir = fileSystem.mkdtemp(path.join(fileSystem.tempDir(), 'eco-public-'));
				try {
					await writePages(['docs/[...slug].md.api.ts']);
					const asset = path.join(publicDir, 'docs/.guide/install.md');
					fileSystem.write(asset, 'public markdown');
					const registry = createRegistry({
						pagesDir,
						templatesExt: ['.tsx'],
						buildMode,
						appConfig: { ...appConfig, absolutePaths: { publicDir } } as EcoPagesAppConfig,
					});
					await expect(registry.init()).rejects.toThrow(
						`${path.join(pagesDir, 'docs/[...slug].md.api.ts')} and ${asset} both claim "/docs/.guide/install.md". Delete ${asset} if the route replaces it, or rename one of them.`,
					);
				} finally {
					fileSystem.remove(publicDir);
				}
			},
		);

		test('accepts a dynamic endpoint file whose requests may end in a static file extension', async () => {
			await writePages(['files/[name].api.ts']);
			const registry = createRegistry({ pagesDir, templatesExt: ['.tsx'] });
			await registry.init();

			expect(registry.templateRoutes.map((route) => route.pathname)).toEqual(['/files/[name]']);
		});

		test('lets a dynamic endpoint through an Integration that refuses Params', async () => {
			await writePages(['api/[id].api.ts']);
			const withoutParams = (templatesExt: string[]) =>
				createRegistry({
					pagesDir,
					templatesExt,
					appConfig: {
						...appConfig,
						integrations: [{ name: 'plain', extensions: ['.ts'], acceptsParams: false }],
					} as EcoPagesAppConfig,
				});

			await withoutParams(['.ts']).init();

			await writePages(['[id].ts']);
			await expect(withoutParams(['.ts']).init()).rejects.toThrow('.ts Pages cannot receive Params');
		});

		test('keeps endpoint routes out of static generation without loading their modules', async () => {
			await writePages(['index.ts', 'blog/[slug].ts', 'api/users/[id].api.ts', 'api/health.api.ts']);
			const loadPageModule = vi.fn(async () => ({
				paths: async () => [{ params: { slug: 'hello' } }],
			}));
			const registry = createRegistry({
				pagesDir,
				templatesExt: ['.ts'],
				buildMode: true,
				pageModuleAdapter: { loadPageModule },
			});
			await registry.init();

			const expansions = await registry.listStaticPathExpansions({ runtimeOrigin: 'http://localhost:3000' });
			const routes = await registry.listStaticGenerationRoutes({ runtimeOrigin: 'http://localhost:3000' });

			expect(expansions.map((expansion) => expansion.pathname)).toEqual(['/blog/hello']);
			expect(routes.map((route) => route.pathname)).toEqual(['/', '/blog/hello']);
			expect(loadPageModule.mock.calls.flat()).toEqual([
				path.join(pagesDir, 'blog/[slug].ts'),
				path.join(pagesDir, 'blog/[slug].ts'),
			]);
		});
	});

	test('loads production filesystem routes from dist/server/routes.json', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-list-'));
		try {
			const pagesDir = path.join(rootDir, 'src/pages');
			const distDir = path.join(rootDir, 'dist');
			await fs.mkdir(pagesDir, { recursive: true });
			await fs.writeFile(path.join(pagesDir, 'orphan.tsx'), 'export default {};\n');
			const productionConfig = {
				rootDir,
				distDir: 'dist',
				absolutePaths: { distDir },
				appRuntime: { sourceKeys: new SourceKeys(rootDir), processedAssets: { isSealed: false } },
			} as unknown as EcoPagesAppConfig;
			writeProductionRouteList(productionConfig, [
				{
					pathname: '/from-list',
					kind: 'exact',
					role: 'page',
					filePath: path.join(pagesDir, 'from-list.tsx'),
					paramNames: [],
				},
			]);

			const registry = createRegistry({ pagesDir, appConfig: productionConfig });
			await registry.init();

			expect(registry.templateRoutes.map((route) => route.pathname)).toEqual(['/from-list']);
		} finally {
			vi.unstubAllEnvs();
			await fs.rm(rootDir, { recursive: true, force: true });
		}
	});

	test('requires a valid route list once the ledger is sealed, and never scans the pages directory', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-list-sealed-'));
		try {
			const pagesDir = path.join(rootDir, 'src/pages');
			const distDir = path.join(rootDir, 'dist');
			await fs.mkdir(path.join(distDir, 'server'), { recursive: true });
			await fs.writeFile(path.join(distDir, 'server/routes.json'), JSON.stringify({ buildId: 'build-1' }));
			const productionConfig = {
				rootDir,
				distDir: 'dist',
				absolutePaths: { distDir },
				appRuntime: { processedAssets: { isSealed: true } },
			} as unknown as EcoPagesAppConfig;
			const glob = vi.spyOn(fileSystem, 'glob');

			const registry = createRegistry({ pagesDir, appConfig: productionConfig });

			await expect(registry.init()).rejects.toThrow(
				/The production route list .*routes\.json is invalid or unreadable\. Run `ecopages build` again\./,
			);
			expect(glob).not.toHaveBeenCalled();
		} finally {
			vi.unstubAllEnvs();
			await fs.rm(rootDir, { recursive: true, force: true });
		}
	});

	test('scans the pages directory in development even when dist/server/routes.json exists', async () => {
		const rootDir = await fs.mkdtemp(path.join(os.tmpdir(), 'eco-route-scan-'));
		try {
			const pagesDir = path.join(rootDir, 'src/pages');
			const distDir = path.join(rootDir, 'dist');
			await fs.mkdir(pagesDir, { recursive: true });
			await fs.writeFile(path.join(pagesDir, 'orphan.ts'), 'export default {};\n');
			const developmentConfig = {
				rootDir,
				distDir: 'dist',
				absolutePaths: { distDir },
				appRuntime: { sourceKeys: new SourceKeys(rootDir), processedAssets: { isSealed: false } },
			} as unknown as EcoPagesAppConfig;
			writeProductionRouteList(developmentConfig, [
				{
					pathname: '/from-list',
					kind: 'exact',
					role: 'page',
					filePath: path.join(pagesDir, 'from-list.ts'),
					paramNames: [],
				},
			]);

			const registry = createRegistry({
				pagesDir,
				templatesExt: ['.ts'],
				appConfig: developmentConfig,
			});
			await registry.init();

			expect(registry.templateRoutes.map((route) => route.pathname)).toEqual(['/orphan']);
		} finally {
			await fs.rm(rootDir, { recursive: true, force: true });
		}
	});
});
