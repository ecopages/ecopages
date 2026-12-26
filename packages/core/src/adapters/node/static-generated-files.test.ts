import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import type { EcoPagesUserConfig } from '../../config/user-config-types.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { SERVER_BUNDLE_MANIFEST_FILENAME } from '../../deployment/production-bundle.ts';
import { SERVER_BUNDLE_DIR } from '../../utils/resolve-entry-file.ts';
import { NodeHttpRequestBridge } from './http-request-bridge.ts';
import { NodeRuntimeHost } from './runtime-host.ts';
import { NodeServerAdapter } from './server-adapter.ts';
import { HttpError } from '../../errors/http-error.ts';
import { ErrorPageRenderer } from '../../route-renderer/error-pages/error-page-renderer.ts';
import { GeneratedFileRouteHandler } from '../shared/http/generated-file-route-handler.ts';
import { createBuildHost } from '../shared/runtime/server-static-builder.ts';

/**
 * The source of a module that exports `eco.file(options)`.
 *
 * @remarks
 * A temporary app has no `@ecopages/core` installed, and the server graph refuses core imported by its path, so the
 * module spells out the declaration `eco.file()` returns: its options and the brand core reads.
 */
const generatedFile = (options: string) =>
	`export default { [Symbol.for('ecopages.generated-file')]: true, ...${options} };`;
const roots: string[] = [];

afterEach(() => {
	vi.unstubAllEnvs();
	vi.restoreAllMocks();
	for (const root of roots.splice(0)) fileSystem.remove(root);
});

/** Writes an app of `files` under a fresh root and builds it in this process, as `ecopages build` does. */
async function buildApp(files: Record<string, string>, config: Partial<EcoPagesUserConfig> = {}) {
	vi.stubEnv('NODE_ENV', 'production');
	const rootDir = fileSystem.mkdtemp(path.join(fileSystem.tempDir(), 'eco-generated-files-'));
	roots.push(rootDir);
	fileSystem.write(path.join(rootDir, 'app.ts'), 'export {};');
	for (const [file, content] of Object.entries(files)) fileSystem.write(path.join(rootDir, file), content);
	const appConfig = await finalizeEcoPagesConfig(
		{ ...config, rootDir, build: { standalone: false } },
		{ globalScriptResolution: 'browser-build' },
	);
	const adapter = new NodeServerAdapter({
		appConfig,
		runtime: requireAppRuntime(appConfig),
		runtimeHost: new NodeRuntimeHost(new NodeHttpRequestBridge()),
		runtimeAssetSetup: 'export',
		serveOptions: {},
		host: createBuildHost(),
	});
	const dist = path.resolve(rootDir, appConfig.distDir);
	return {
		rootDir,
		appConfig,
		adapter,
		clientDir: appConfig.absolutePaths.distDir,
		manifest: path.join(dist, SERVER_BUNDLE_DIR, SERVER_BUNDLE_MANIFEST_FILENAME),
		serverDir: path.join(dist, SERVER_BUNDLE_DIR),
		request: (pathname: string, headers?: HeadersInit) =>
			adapter.handleRequest(new Request(`http://localhost:3000${pathname}`, { headers })),
	};
}

const ENDPOINT = `export const GET = { method: 'GET', handler: () => new Response('ok') };`;

const MARKDOWN_TWINS = generatedFile(`{
	paths: async () => [{ params: { slug: ['guide', 'install'] } }],
	content: ({ params }) => '# ' + params.slug.join('/') + ' ' + process.env.ECO_GENERATED_FIXTURE,
}`);

describe('A build whose only generated routes are Generated Files', () => {
	it('writes every file and bundles no server', async () => {
		vi.stubEnv('ECO_GENERATED_FIXTURE', 'during build');
		const app = await buildApp({
			'src/pages/index.html': '<h1>Home</h1>',
			'src/pages/docs/guide/install.html': '<h1>Install</h1>',
			'src/pages/docs/internal/notes.html': '<h1>Notes</h1>',
			'src/pages/llms.txt.file.ts': generatedFile(`{ content: () => '# Docs' }`),
			'src/pages/search.json.file.ts': generatedFile(`{ content: () => ({ pages: ['/docs/guide/install'] }) }`),
			'src/pages/docs/[...slug].md.file.ts': MARKDOWN_TWINS,
		});
		try {
			await app.adapter.buildStatic();

			expect(fileSystem.exists(app.serverDir)).toBe(false);
			expect(fileSystem.readFileSync(path.join(app.clientDir, 'llms.txt'))).toBe('# Docs');
			expect(fileSystem.readFileSync(path.join(app.clientDir, 'search.json'))).toBe(
				'{"pages":["/docs/guide/install"]}',
			);
			expect(fileSystem.readFileSync(path.join(app.clientDir, 'docs/guide/install.md'))).toBe(
				'# guide/install during build',
			);
		} finally {
			await app.adapter.dispose();
		}
	});
});

describe('A build with an endpoint and a Generated File', () => {
	it('serves the written files from a server, negotiating a twin only where one was written', async () => {
		vi.stubEnv('ECO_GENERATED_FIXTURE', 'during build');
		const app = await buildApp({
			'src/pages/health.api.ts': ENDPOINT,
			'src/pages/docs/guide/install.html': '<h1>Install</h1>',
			'src/pages/docs/internal/notes.html': '<h1>Notes</h1>',
			'src/pages/docs/[...slug].md.file.ts': MARKDOWN_TWINS,
		});
		try {
			await app.adapter.buildStatic();
			vi.stubEnv('ECO_GENERATED_FIXTURE', 'during request');

			const markdown = await app.request('/docs/guide/install/', { Accept: 'text/markdown' });
			expect(markdown.headers.get('Vary')).toBe('Accept');
			expect(await markdown.text()).toBe('# guide/install during build');

			const withoutTwin = await app.request('/docs/internal/notes/', { Accept: 'text/markdown' });
			expect(withoutTwin.status).toBe(200);
			expect(withoutTwin.headers.get('Vary')).toBe('Accept');
			expect(await withoutTwin.text()).toContain('<h1>Notes</h1>');

			const direct = await app.request('/docs/guide/install.md?q=ignored');
			expect(await direct.text()).toBe('# guide/install during build');
			expect((await app.request('/docs/internal/notes.md')).status).toBe(404);
			expect((await app.request('/docs/guide%2Finstall.md')).status).toBe(404);
		} finally {
			await app.adapter.dispose();
		}
	});

	it('fails naming the Generated File whose content throws, and writes no deploy manifest', async () => {
		const app = await buildApp({
			'src/pages/health.api.ts': ENDPOINT,
			'src/pages/llms.txt.file.ts': generatedFile(`{ content: () => { throw new Error('index unavailable'); } }`),
		});
		try {
			await expect(app.adapter.buildStatic()).rejects.toThrow(
				/src\/pages\/llms\.txt\.file\.ts: content failed: index unavailable/u,
			);
			expect(fileSystem.exists(app.manifest)).toBe(false);
		} finally {
			await app.adapter.dispose();
		}
	});

	it('serves the written file with its source gone and its generator refusing to run, and still answers the endpoint', async () => {
		const app = await buildApp({
			'src/pages/health.api.ts': ENDPOINT,
			'src/pages/llms.txt.file.ts': generatedFile(`{
	content: () => {
		if (process.env.ECO_GENERATED_FIXTURE === 'request') throw new Error('a Generated File ran at request time');
		return '# Docs';
	},
}`),
		});
		try {
			await app.adapter.buildStatic();
			expect(fileSystem.exists(app.manifest)).toBe(true);
			fileSystem.remove(path.join(app.rootDir, 'src/pages/llms.txt.file.ts'));
			vi.stubEnv('ECO_GENERATED_FIXTURE', 'request');

			const file = await app.request('/llms.txt');
			expect(file.status).toBe(200);
			expect(await file.text()).toBe('# Docs');
			expect(file.headers.get('Content-Type')).toBe('text/plain');
			expect(await (await app.request('/health')).text()).toBe('ok');
		} finally {
			await app.adapter.dispose();
		}
	});
});

describe('A Generated File at the path of a framework default', () => {
	it.each([
		['a static build', {}],
		['a server build', { 'src/pages/health.api.ts': ENDPOINT }],
	])('replaces the default robots.txt and error pages in %s', async (_kind, files: Record<string, string>) => {
		const app = await buildApp({
			...files,
			'src/pages/index.html': '<h1>Home</h1>',
			'src/pages/robots.txt.file.ts': generatedFile(`{ content: () => 'user-agent: generated' }`),
			'src/pages/404.html.file.ts': generatedFile(`{ content: () => '<h1>Generated 404</h1>' }`),
		});
		const read = (file: string) => fileSystem.readFileSync(path.join(app.clientDir, file));
		try {
			await app.adapter.buildStatic();

			expect(read('robots.txt')).toBe('user-agent: generated');
			expect(read('404.html')).toBe('<h1>Generated 404</h1>');
			expect(read('500.html')).toContain('Something went wrong');

			const missing = await app.request('/missing');
			expect(missing.status).toBe(404);
			expect(await missing.text()).toBe('<h1>Generated 404</h1>');
		} finally {
			await app.adapter.dispose();
		}
	});

	it('keeps the message of a 403 beside a dynamic .html Generated File that does not list it', async () => {
		const app = await buildApp({
			'src/pages/health.api.ts': ENDPOINT,
			'src/pages/[name].html.file.ts': generatedFile(`{
	paths: async () => [{ params: { name: 'about' } }],
	content: () => '<h1>About</h1>',
}`),
		});
		try {
			await app.adapter.buildStatic();
			expect(fileSystem.exists(path.join(app.clientDir, '403.html'))).toBe(true);
			const generatedFiles = new GeneratedFileRouteHandler({
				appConfig: app.appConfig,
				staticOutputDir: app.clientDir,
				importServerModule: async () => ({}),
				notFound: async () => new Response(null, { status: 404 }),
			});
			const errorPages = new ErrorPageRenderer({
				appConfig: app.appConfig,
				readGeneratedFile: (pathname) => generatedFiles.readFile(pathname),
			});

			const { body } = await errorPages.render({ status: 403, error: HttpError.Forbidden('Members only') });

			expect(body).toContain('Members only');
		} finally {
			await app.adapter.dispose();
		}
	});

	it.each<[string, Record<string, string>, Partial<EcoPagesUserConfig>, string]>([
		['the robotsTxt setting', {}, { robotsTxt: { preferences: { '*': ['/admin'] } } }, 'robots.txt'],
		['a public robots.txt', { 'src/public/robots.txt': 'user-agent: public' }, {}, 'robots.txt'],
		['a 404 Page', { 'src/pages/404.html': '<h1>Page 404</h1>' }, {}, '404.html'],
		['a public 404.html', { 'src/public/404.html': '<h1>Public 404</h1>' }, {}, '404.html'],
	])('fails the build beside %s, naming the Generated File', async (_other, files, config, file) => {
		const app = await buildApp(
			{
				...files,
				'src/pages/index.html': '<h1>Home</h1>',
				[`src/pages/${file}.file.ts`]: generatedFile(`{ content: () => 'generated' }`),
			},
			config,
		);
		try {
			await expect(app.adapter.buildStatic()).rejects.toThrow(
				new RegExp(`src/pages/${file}\\.file\\.ts.* (?:collides with|both claim) `, 'u'),
			);
		} finally {
			await app.adapter.dispose();
		}
	});
});
