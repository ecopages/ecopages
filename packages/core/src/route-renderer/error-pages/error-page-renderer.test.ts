import fs from 'node:fs';
import os from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { HttpError } from '../../errors/http-error.ts';
import { ErrorPageRenderer } from './error-page-renderer.ts';
import { SourceKeys } from '../../utils/source-key.ts';

const appConfig = {
	rootDir: '/app',
	baseUrl: 'http://localhost:3000',
	absolutePaths: {
		error404TemplatePath: '/app/src/pages/404.kita.tsx',
		error500TemplatePath: '/app/src/pages/500.kita.tsx',
	},
} as EcoPagesAppConfig;

function createView(file = '/app/src/views/not-found.kita.tsx') {
	return Object.assign(() => null, {
		config: { identity: { integration: 'fixture', file } },
	}) as never;
}

describe('ErrorPageRenderer', () => {
	afterEach(() => {
		vi.restoreAllMocks();
	});

	it('prefers a filesystem template over a registered loader', async () => {
		vi.spyOn(fileSystem, 'exists').mockImplementation((candidate) => candidate === '/app/src/pages/404.kita.tsx');
		const execute = vi.fn(async () => ({
			body: '<html>filesystem</html>',
			metadata: { title: 'Page', description: 'Page description' },
		}));
		const loader = vi.fn(async () => ({ default: createView() }));
		const renderer = new ErrorPageRenderer({
			appConfig,
			routeRendererFactory: {
				getPageRenderer: vi.fn(() => ({
					execute,
					loadPageModule: vi.fn(async () => ({ default: createView() })),
				})),
				getExplicitViewRenderer: vi.fn(),
			},
			errorPageLoaders: { notFound: loader },
		});

		const result = await renderer.render({ kind: 'notFound' });

		expect(result).toEqual({ body: '<html>filesystem</html>' });
		expect(loader).not.toHaveBeenCalled();
	});

	it('renders a registered view when no filesystem template exists', async () => {
		vi.spyOn(fileSystem, 'exists').mockReturnValue(false);
		const renderToResponse = vi.fn(async () => new Response('<html>registered</html>'));
		const renderer = new ErrorPageRenderer({
			appConfig,
			routeRendererFactory: {
				getPageRenderer: vi.fn(),
				getExplicitViewRenderer: vi.fn(() => ({
					renderExplicitView: renderToResponse,
					executeExplicitView: vi.fn(),
				})),
			},
			errorPageLoaders: {
				notFound: async () => ({ default: createView() }),
			},
		});

		const result = await renderer.render({ kind: 'notFound' });

		expect(result.body).toBe('<html>registered</html>');
		expect(renderToResponse).toHaveBeenCalledWith(expect.anything(), { status: 404 }, { status: 404 });
	});

	it('falls back to the built-in document when no custom source exists', async () => {
		vi.spyOn(fileSystem, 'exists').mockReturnValue(false);
		const renderer = new ErrorPageRenderer({ appConfig });

		const result = await renderer.render({ kind: 'notFound' });

		expect(result.body).toContain('eco-error-page__title">Not Found</h1>');
	});

	it('renders a filesystem error page from the production map at a sealed start, reading no source', async () => {
		const exists = vi.spyOn(fileSystem, 'exists').mockReturnValue(false);
		const sourceKeys = new SourceKeys('/app');
		sourceKeys.seal({ declared: {}, paths: {} });
		const execute = vi.fn(async () => ({
			body: '<html>production-404</html>',
			metadata: { title: 'Page', description: 'Page description' },
		}));
		const renderer = new ErrorPageRenderer({
			appConfig: {
				...appConfig,
				appRuntime: {
					sourceKeys,
					processedAssets: { isSealed: true },
					productionServerModules: {
						outdir: '/app/dist/server',
						modules: { 'src/pages/404.kita.tsx': '404.mjs' },
					},
				},
			} as unknown as EcoPagesAppConfig,
			routeRendererFactory: {
				getPageRenderer: vi.fn(() => ({
					execute,
					loadPageModule: vi.fn(async () => ({ default: createView() })),
				})),
				getExplicitViewRenderer: vi.fn(),
			},
		});

		const result = await renderer.render({ kind: 'notFound' });

		expect(result).toEqual({ body: '<html>production-404</html>' });
		expect(exists.mock.calls.filter(([file]) => file.startsWith('/app/src/'))).toEqual([]);
	});

	it('renders the built-in forbidden document for status 403', async () => {
		vi.spyOn(fileSystem, 'exists').mockReturnValue(false);
		const renderer = new ErrorPageRenderer({ appConfig });

		const result = await renderer.render({
			kind: 'forbidden',
			error: HttpError.Forbidden('Admin only'),
		});

		expect(result.body).toContain('eco-error-page__title">Forbidden</h1>');
		expect(result.body).toContain('Admin only');
	});

	it('renders a generic built-in document for non-factory 4xx statuses', async () => {
		vi.spyOn(fileSystem, 'exists').mockReturnValue(false);
		const renderer = new ErrorPageRenderer({ appConfig });

		const result = await renderer.render({ status: 418, error: new Error("I'm a teapot") });

		expect(result.body).toContain('eco-error-page__title">Error 418</h1>');
		expect(result.body).toContain('I&#39;m a teapot');
	});

	it('does not re-enter a custom source from renderBuiltIn', async () => {
		vi.spyOn(fileSystem, 'exists').mockReturnValue(true);
		const renderer = new ErrorPageRenderer({
			appConfig,
			errorPageLoaders: {
				serverError: async () => {
					throw new Error('should not load');
				},
			},
		});

		vi.stubEnv('NODE_ENV', 'production');
		const result = renderer.renderBuiltIn({ kind: 'serverError', error: new Error('secret') });

		expect(result.body).toContain('eco-error-page__title">Something went wrong</h1>');
		expect(result.body).not.toContain('secret');
	});

	describe('public error files', () => {
		const withPublicDir = (files: Record<string, string>) => {
			const root = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-error-page-public-')));
			fs.mkdirSync(path.join(root, 'public'));
			for (const [name, contents] of Object.entries(files)) {
				fs.writeFileSync(path.join(root, 'public', name), contents);
			}
			cleanups.push(() => fs.rmSync(root, { recursive: true, force: true }));
			return {
				...appConfig,
				absolutePaths: { publicDir: path.join(root, 'public') },
			} as unknown as EcoPagesAppConfig;
		};
		const cleanups: Array<() => void> = [];

		afterEach(() => {
			for (const cleanup of cleanups.splice(0)) cleanup();
		});

		it('renders a public 404.html in place of the built-in document', async () => {
			const renderer = new ErrorPageRenderer({
				appConfig: withPublicDir({ '404.html': '<html>public 404</html>' }),
			});

			expect((await renderer.render({ kind: 'notFound' })).body).toBe('<html>public 404</html>');
		});

		it('renders the public 500.html for a server error status', async () => {
			const renderer = new ErrorPageRenderer({
				appConfig: withPublicDir({ '500.html': '<html>public 500</html>' }),
			});

			expect((await renderer.render({ kind: 'serverError', status: 503 })).body).toBe('<html>public 500</html>');
		});

		it('renders the built-in document for a status with no public file', async () => {
			const renderer = new ErrorPageRenderer({
				appConfig: withPublicDir({ '404.html': '<html>public 404</html>' }),
			});

			expect((await renderer.render({ kind: 'forbidden' })).body).toContain(
				'eco-error-page__title">Forbidden</h1>',
			);
		});

		it('renders a Generated File in place of the built-in document, only for the status it writes', async () => {
			const renderer = new ErrorPageRenderer({
				appConfig: withPublicDir({}),
				readGeneratedFile: async (pathname) =>
					pathname === '/404.html' ? '<html>generated 404</html>' : undefined,
			});

			expect((await renderer.render({ kind: 'notFound' })).body).toBe('<html>generated 404</html>');
			expect((await renderer.render({ kind: 'forbidden' })).body).toContain('Forbidden</h1>');
		});

		describe('at a production start', () => {
			const startConfig = (recorded: number[], distFiles: Record<string, string>) => {
				const dist = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-error-page-dist-')));
				cleanups.push(() => fs.rmSync(dist, { recursive: true, force: true }));
				for (const [name, contents] of Object.entries(distFiles)) {
					fs.writeFileSync(path.join(dist, name), contents);
				}
				return {
					...appConfig,
					absolutePaths: { distDir: dist, publicDir: path.join(dist, 'no-source-public') },
					recordedPublicErrorPages: recorded,
				} as unknown as EcoPagesAppConfig;
			};

			it('serves the dist copy of a public file the build recorded, without reading a public folder', async () => {
				const renderer = new ErrorPageRenderer({
					appConfig: startConfig([404], { '404.html': '<html>public 404</html>' }),
				});

				expect((await renderer.render({ kind: 'notFound' })).body).toBe('<html>public 404</html>');
			});

			it('renders the built-in document over the exported default the build did not record as public', async () => {
				const renderer = new ErrorPageRenderer({
					appConfig: startConfig([], { '404.html': '<html>exported default</html>' }),
				});

				expect((await renderer.render({ kind: 'notFound' })).body).toContain(
					'eco-error-page__title">Not Found</h1>',
				);
			});
		});

		it('names a registered error page as the custom source, beside a public file', () => {
			const loader = Object.assign(async () => ({ default: createView() }), {
				filePath: '/app/src/views/404.tsx',
			});
			const renderer = new ErrorPageRenderer({
				appConfig: withPublicDir({ '404.html': '<html>public 404</html>' }),
				errorPageLoaders: { notFound: loader },
			});

			expect(renderer.customSourceName('notFound')).toBe('/app/src/views/404.tsx');
			expect(renderer.customSourceName('serverError')).toBeUndefined();
			expect(renderer.publicFile('notFound')).toMatch(/public\/404\.html$/u);
			expect(renderer.publicFile('serverError')).toBeUndefined();
		});
	});
});
