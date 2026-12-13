import { describe, expect, it, vi } from 'vitest';
import { PageModuleLoaderService } from './page-module-loader.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import type {
	EcoPageFile,
	GetMetadata,
	PageBuildContext,
	PageRequestContext,
	StaticEcoPageComponent,
} from '../../types/contracts.ts';
import type { EcoPageComponent } from '../../types/eco-api-types.ts';
import { HttpError } from '../../errors/http-error.ts';
import { eco } from '../../eco/eco.ts';
import type { AppModuleLoaderContract } from '../../build/server/app-module-loader.service.ts';

/** A module loader member for tests that import no view by its source key. */
const rejectSourceImport = async (): Promise<never> => {
	throw new Error('This test imports no view by its source key.');
};

describe('PageModuleLoaderService', () => {
	const appConfig = {
		rootDir: '/app',
		defaultMetadata: {
			title: 'Default title',
			description: 'Default description',
		},
		appRuntime: {
			origin: 'http://localhost:3000',
		},
	} as unknown as EcoPagesAppConfig;

	it('should resolve props via getPropsForPage', async () => {
		const service = new PageModuleLoaderService(appConfig);
		const result = await service.getPropsForPage({
			getProps: { context: 'build', run: async () => ({ title: 'Page title' }) },
			params: { slug: 'a' },
		});

		expect(result.props).toEqual({ title: 'Page title' });
	});

	it("gives a Static Page's props hook the build context only", async () => {
		const service = new PageModuleLoaderService(appConfig);
		const run = vi.fn(async (_context: PageBuildContext) => ({}));

		await service.getPropsForPage({
			getProps: { context: 'build', run },
			params: { slug: 'a' },
			request: new Request('http://localhost:3000/a'),
			query: { tab: 'x' },
			locals: { session: { userId: 'ignored' } },
		});

		expect(run).toHaveBeenCalledWith({
			params: { slug: 'a' },
			appConfig,
			runtimeOrigin: 'http://localhost:3000',
		});
	});

	it("gives a Dynamic Page's props hook the request, Params, Query and Locals", async () => {
		const service = new PageModuleLoaderService(appConfig);
		const request = new Request('http://localhost:3000/a?tab=x');
		const run = vi.fn(async (context: PageRequestContext) => ({ url: context.request.url }));

		const result = await service.getPropsForPage({
			getProps: { context: 'request', run },
			params: { slug: 'a' },
			request,
			query: { tab: 'x' },
			locals: { session: { userId: 'u1' } },
		});

		expect(run).toHaveBeenCalledWith({
			params: { slug: 'a' },
			appConfig,
			runtimeOrigin: 'http://localhost:3000',
			request,
			query: { tab: 'x' },
			locals: { session: { userId: 'u1' } },
		});
		expect(result.props).toEqual({ url: 'http://localhost:3000/a?tab=x' });
	});

	it("fails a Dynamic Page's props hook without a request instead of running it", async () => {
		const service = new PageModuleLoaderService(appConfig);
		const run = vi.fn(async () => ({}));

		await expect(service.getPropsForPage({ getProps: { context: 'request', run } })).rejects.toThrow(
			"A Dynamic Page's props hook runs only for a request",
		);
		expect(run).not.toHaveBeenCalled();
	});

	it("reads a Dynamic Page's props hook as a request hook", async () => {
		const service = new PageModuleLoaderService(appConfig);
		const Page = eco.page({
			cache: 'dynamic',
			props: async ({ locals }) => ({ locals }),
			render: () => 'ok',
		});

		const result = await service.resolvePageModule({
			file: '/app/pages/index.tsx',
			importPageFileFn: async () => ({ default: Page }),
		});

		expect(result.getProps).toEqual({ context: 'request', run: Page.props });
	});

	it('should preserve HttpError from the props hook', async () => {
		const service = new PageModuleLoaderService(appConfig);
		const notFound = HttpError.NotFound('Unknown docs entry');

		await expect(
			service.getPropsForPage({
				getProps: {
					context: 'build',
					run: async () => {
						throw notFound;
					},
				},
			}),
		).rejects.toBe(notFound);
	});

	it('should wrap unexpected props hook failures', async () => {
		const service = new PageModuleLoaderService(appConfig);

		await expect(
			service.getPropsForPage({
				getProps: {
					context: 'build',
					run: async () => {
						throw new Error('boom');
					},
				},
			}),
		).rejects.toThrow('Error fetching props: boom');
	});

	it.each(['params', 'query'])('should reject a props hook that returns %s, which the route sets', async (key) => {
		const service = new PageModuleLoaderService(appConfig);

		await expect(
			service.getPropsForPage({
				getProps: { context: 'build', run: async () => ({ [key]: {} }) },
				file: 'pages/post.tsx',
			}),
		).rejects.toThrow(`The props hook of pages/post.tsx returned "${key}", a key render receives from the route.`);
	});

	it('should pass a props hook that sets a route key to undefined, which the route overwrites', async () => {
		const service = new PageModuleLoaderService(appConfig);

		await expect(
			service.getPropsForPage({
				getProps: { context: 'build', run: async () => ({ title: 'a', query: undefined }) },
			}),
		).resolves.toEqual({ props: { title: 'a', query: undefined } });
	});

	it('should pass a props hook that returns null through unchanged', async () => {
		const service = new PageModuleLoaderService(appConfig);

		await expect(
			service.getPropsForPage({ getProps: { context: 'build', run: async () => null as never } }),
		).resolves.toEqual({ props: null });
	});

	it('should merge default and dynamic metadata', async () => {
		const service = new PageModuleLoaderService({
			...appConfig,
			defaultMetadata: { ...appConfig.defaultMetadata, image: '/default.png' },
		});
		const metadata = await service.getMetadataPropsForPage({
			getMetadata: async ({ props }) => ({
				title: String(props.title),
				description: 'Dynamic description',
			}),
			context: {
				props: { title: 'Dynamic title' },
				appConfig,
				params: {},
				query: {},
			},
		});

		expect(metadata).toEqual({
			title: 'Dynamic title',
			description: 'Dynamic description',
			image: '/default.png',
		});
	});

	it('merges page robots directives over the default ones, one directive at a time', async () => {
		const service = new PageModuleLoaderService({
			...appConfig,
			defaultMetadata: { ...appConfig.defaultMetadata, robots: { index: false } },
		});
		const metadata = await service.getMetadataPropsForPage({
			getMetadata: async () => ({ title: 'Page', description: 'A page', robots: { follow: false } }),
			context: { props: {}, appConfig, params: {}, query: {} },
		});

		expect(metadata.robots).toEqual({ index: false, follow: false });
	});

	it.each([
		[undefined, { index: false }],
		[
			{ index: undefined, follow: false },
			{ index: false, follow: false },
		],
	])('keeps a default robots directive the page gives as undefined (%j)', async (robots, expected) => {
		const service = new PageModuleLoaderService({
			...appConfig,
			defaultMetadata: { ...appConfig.defaultMetadata, robots: { index: false } },
		});
		const metadata = await service.getMetadataPropsForPage({
			getMetadata: async () => ({ title: 'Page', description: 'A page', robots }),
			context: { props: {}, appConfig, params: {}, query: {} },
		});

		expect(metadata.robots).toEqual(expected);
	});

	it('should resolve page module using provided importer and read the data hooks from the Page', async () => {
		const service = new PageModuleLoaderService(appConfig);
		const Page = (() => 'ok') as StaticEcoPageComponent<Record<string, unknown>>;
		Page.props = async () => ({ from: 'component-static' });
		Page.metadata = async () => ({
			title: 'component-metadata',
			description: 'component-description',
		});

		const module = {
			default: Page,
			extra: 'integration-value',
		} satisfies EcoPageFile<{ extra: string }>;

		const result = await service.resolvePageModule({
			file: '/app/pages/index.tsx',
			importPageFileFn: async () => module,
		});

		expect(result.getProps).toEqual({ context: 'build', run: Page.props });
		expect(result.getMetadata).toBe(Page.metadata);
		expect(result.integrationSpecificProps).toEqual({ extra: 'integration-value' });
		expect(result.module).toBe(module);
	});

	it.each(['getStaticProps', 'getStaticPaths', 'getMetadata', 'cache'])(
		'rejects a page module that still exports %s, naming the file and the migration docs',
		async (legacyExport) => {
			const service = new PageModuleLoaderService(appConfig);
			const Page = (() => 'ok') as EcoPageComponent<any>;
			const module = { default: Page, [legacyExport]: async () => ({}) } as unknown as EcoPageFile;

			await expect(
				service.resolvePageModule({ file: '/app/src/pages/index.tsx', importPageFileFn: async () => module }),
			).rejects.toThrow(
				new RegExp(
					`/app/src/pages/index\\.tsx.*${legacyExport}.*eco\\.page.*migrating-from-staticprops-and-staticpaths`,
				),
			);
			expect(() => service.assertNoLegacyPageExports('/app/src/pages/index.tsx', module)).toThrow(legacyExport);
		},
	);

	it('lists every legacy export a page module still has', () => {
		const service = new PageModuleLoaderService(appConfig);
		const module = {
			default: (() => 'ok') as EcoPageComponent<any>,
			getStaticProps: async () => ({ props: {} }),
			getMetadata: async () => ({}),
		} as unknown as EcoPageFile;

		expect(() => service.assertNoLegacyPageExports('/app/src/pages/a.tsx', module)).toThrow(
			'getStaticProps, getMetadata',
		);
	});

	it('accepts a page module without legacy exports', () => {
		const service = new PageModuleLoaderService(appConfig);
		const module = { default: (() => 'ok') as EcoPageComponent<any>, getStaticProps: undefined } as EcoPageFile;

		expect(() => service.assertNoLegacyPageExports('/app/src/pages/a.tsx', module)).not.toThrow();
	});

	it('should resolve page data end-to-end', async () => {
		const service = new PageModuleLoaderService(appConfig);
		const result = await service.resolvePageData({
			pageModule: {
				getProps: { context: 'build', run: async () => ({ title: 'From props' }) },
				getMetadata: async ({ props }) => ({
					title: String(props.title),
					description: 'From metadata',
				}),
			},
			routeOptions: {
				file: '/app/pages/index.tsx',
				params: {},
				query: {},
			},
		});

		expect(result).toEqual({
			props: { title: 'From props' },
			metadata: { title: 'From props', description: 'From metadata' },
		});
	});

	it('should give metadata the props passed with the render over the hook props', async () => {
		const service = new PageModuleLoaderService(appConfig);
		const result = await service.resolvePageData({
			pageModule: {
				getProps: { context: 'build', run: async () => ({ title: 'Static', kept: 'static' }) },
				getMetadata: async ({ props }) => ({ title: String(props.title), description: String(props.kept) }),
			},
			routeOptions: {
				file: '/app/views/latest.kita.tsx',
				params: {},
				query: {},
				props: { title: 'Explicit' },
			},
		});

		expect(result).toEqual({
			props: { title: 'Explicit', kept: 'static' },
			metadata: { title: 'Explicit', description: 'static' },
		});
	});

	it('should pass explicit render props to metadata', async () => {
		const service = new PageModuleLoaderService(appConfig);
		const result = await service.resolvePageData({
			pageModule: {
				getMetadata: async ({ props }) => ({
					title: String((props.release as { title: string }).title),
					description: 'Release',
				}),
			},
			routeOptions: {
				file: '/app/views/latest.kita.tsx',
				params: {},
				query: {},
				props: { release: { title: '1.2.0' } },
			},
		});

		expect(result.metadata.title).toBe('1.2.0');
		expect(result.metadata.description).toBe('Release');
	});

	it('keeps metadata active when the props hook is skipped', async () => {
		const service = new PageModuleLoaderService(appConfig);
		const getMetadata = async ({ params }: Parameters<GetMetadata>[0]) => ({
			title: String(params.slug),
			description: 'Route metadata',
		});
		const result = await service.resolvePageData({
			pageModule: { getMetadata },
			routeOptions: {
				file: '/app/pages/products/[slug].tsx',
				params: { slug: 'new-product' },
				query: {},
				skipPropsHook: true,
			},
		});

		expect(result).toEqual({
			props: {},
			metadata: { title: 'new-product', description: 'Route metadata' },
		});
	});

	it('should import page files through the app-owned module loader', async () => {
		const calls: Array<unknown> = [];
		const expectedModule = {
			default: (() => 'ok') as EcoPageComponent<any>,
		} as EcoPageFile;
		const service = new PageModuleLoaderService({
			...appConfig,
			appRuntime: {
				origin: 'http://localhost:3000',
				moduleLoader: {
					async importModule<T = unknown>(filePath: string): Promise<T> {
						calls.push(filePath);
						return expectedModule as T;
					},
					importSourceModule: rejectSourceImport,
				} satisfies AppModuleLoaderContract,
			},
		} as unknown as EcoPagesAppConfig);

		const result = await service.importPageFile('/app/src/pages/index.tsx');

		expect(result).toBe(expectedModule);
		expect(calls).toEqual(['/app/src/pages/index.tsx']);
	});

	it('keeps the original import failure as the cause of the import error', async () => {
		const original = new Error('x');
		const service = new PageModuleLoaderService({
			...appConfig,
			appRuntime: {
				origin: 'http://localhost:3000',
				moduleLoader: {
					async importModule(): Promise<never> {
						throw original;
					},
					importSourceModule: rejectSourceImport,
				} satisfies AppModuleLoaderContract,
			},
		} as unknown as EcoPagesAppConfig);

		const failure = await service.importPageFile('/app/src/pages/broken.tsx').catch((error: unknown) => error);

		expect((failure as Error).message).toBe('[ecopages] Error importing page file: Error: x');
		expect((failure as Error).cause).toBe(original);
		expect(((failure as Error).cause as Error).stack).toContain('Error: x');
	});

	it('keeps an HttpError of the module load, such as the 503 of a restarting dev server', async () => {
		const restarting = new HttpError(503, 'The dev server is restarting; reload the page.');
		const service = new PageModuleLoaderService({
			...appConfig,
			appRuntime: {
				origin: 'http://localhost:3000',
				moduleLoader: {
					async importModule(): Promise<never> {
						throw restarting;
					},
					importSourceModule: rejectSourceImport,
				} satisfies AppModuleLoaderContract,
			},
		} as unknown as EcoPagesAppConfig);

		await expect(service.importPageFile('/app/src/pages/index.tsx')).rejects.toBe(restarting);
	});

	it('should reuse a preloaded page module without importing again', async () => {
		const calls: Array<unknown> = [];
		const expectedModule = {
			default: (() => 'ok') as EcoPageComponent<any>,
		} as EcoPageFile;
		const service = new PageModuleLoaderService({
			...appConfig,
			appRuntime: {
				origin: 'http://localhost:3000',
				moduleLoader: {
					async importModule<T = unknown>(filePath: string): Promise<T> {
						calls.push(filePath);
						return expectedModule as T;
					},
					importSourceModule: rejectSourceImport,
				} satisfies AppModuleLoaderContract,
			},
		} as unknown as EcoPagesAppConfig);

		const resolved = await service.resolvePageModule({
			file: '/app/src/pages/index.tsx',
			pageModule: expectedModule,
		});

		expect(resolved.module).toBe(expectedModule);
		expect(calls).toEqual([]);
	});
});
