import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { expect, it, vi } from 'vitest';
import { finalizeEcoPagesConfig } from '../../config/assembly/finalize-config.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { NodeHttpRequestBridge } from './http-request-bridge.ts';
import { NodeRuntimeHost } from './runtime-host.ts';
import { NodeServerAdapter } from './server-adapter.ts';
import { createBuildHost } from '../shared/runtime/server-static-builder.ts';

it('emits listed Markdown Endpoint paths and negotiates them from production output', async () => {
	vi.stubEnv('NODE_ENV', 'production');
	const rootDir = fileSystem.mkdtemp(path.join(fileSystem.tempDir(), 'eco-static-endpoints-'));
	try {
		fileSystem.write(path.join(rootDir, 'app.ts'), 'export {};');
		fileSystem.write(path.join(rootDir, 'src/pages/docs/guide/install.html'), '<h1>Install</h1>');
		fileSystem.write(
			path.join(rootDir, 'src/pages/docs/[...slug].md.api.ts'),
			`export const paths = () => [{ params: { slug: ['guide', 'install'] } }];
			export const GET = {
				method: 'GET',
				handler: ({ params }) => new Response('# ' + params.slug.join('/') + ' ' + process.env.ECO_EXPORT_FIXTURE, {
					headers: { 'Content-Type': 'text/markdown' },
				}),
			};`,
		);
		vi.stubEnv('ECO_EXPORT_FIXTURE', 'during build');
		const appConfig = await finalizeEcoPagesConfig(
			{ rootDir, build: { standalone: false } },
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
		try {
			await adapter.buildStatic();
			expect(fileSystem.readFileSync(path.join(appConfig.absolutePaths.distDir, 'docs/guide/install.md'))).toBe(
				'# guide/install during build',
			);
			vi.stubEnv('ECO_EXPORT_FIXTURE', 'during request');
			const request = (pathname: string, headers?: HeadersInit) =>
				adapter.handleRequest(new Request(`http://localhost:3000${pathname}`, { headers }));
			const markdown = await request('/docs/guide/install', { Accept: 'text/markdown' });
			expect(markdown.headers.get('Vary')).toBe('Accept');
			expect(await markdown.text()).toBe('# guide/install during build');
			expect(await (await request('/docs/guide/install.md')).text()).toBe('# guide/install during build');
			expect((await request('/docs/unlisted.md')).status).toBe(404);
		} finally {
			await adapter.dispose();
		}
	} finally {
		fileSystem.remove(rootDir);
	}
});
