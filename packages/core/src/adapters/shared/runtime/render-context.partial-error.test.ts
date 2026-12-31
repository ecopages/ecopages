import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTestAppConfig } from '@ecopages/testing';
import { testIntegration } from '../../../__fixtures__/test-integration.ts';
import { HttpError } from '../../../errors/http-error.ts';
import { PageRenderError, PartialRenderError } from '../../../errors/page-render-error.ts';
import { appLogger } from '../../../global/app-logger.ts';
import { StringMarkupRenderer } from '../../../route-renderer/orchestration/string-markup-renderer.ts';
import { createRequestPath } from '../../../router/server/request-path.ts';
import type { EcoFunctionComponent, EcoPageComponent, ErrorHandler } from '../../../types/contracts.ts';
import { requireAppRuntime } from '../../../utils/app-runtime.ts';
import { ApiRequestPipeline, compileApiRoutes } from '../http/api-request-pipeline.ts';
import { createRenderContext } from './render-context.ts';

class PartialErrorTestRenderer extends StringMarkupRenderer {
	declare name: string;
}

describe('A view that throws in a partial answers an error fragment', () => {
	let rootDir = '';
	const renderPageFailure = vi.fn(async () => new Response('<html>500 page</html>', { status: 500 }));

	beforeEach(() => {
		vi.spyOn(appLogger, 'error').mockImplementation(() => appLogger);
		vi.stubEnv('NODE_ENV', 'development');
		renderPageFailure.mockClear();
	});

	afterEach(() => {
		vi.restoreAllMocks();
		vi.unstubAllEnvs();
		rmSync(rootDir, { recursive: true, force: true });
	});

	async function createHandlers() {
		rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'partial-error-')));
		const appConfig = await createTestAppConfig({ rootDir, integrations: [] });
		const plugin = testIntegration({
			name: 'kitajs',
			extensions: ['.kita.tsx'],
			renderer: PartialErrorTestRenderer,
		});
		await plugin.setup({ appConfig, runtime: requireAppRuntime(appConfig) });

		const createView = (render: (props: { message?: string }) => string) => {
			const view = render as unknown as EcoPageComponent<{ message?: string }> &
				EcoFunctionComponent<{ message?: string }, string>;
			view.config = {
				integration: 'kitajs',
				identity: { id: 'view', file: path.join(rootDir, 'view.kita.tsx'), integration: 'kitajs' },
			};
			return view;
		};
		const renderContext = createRenderContext({ integrations: [plugin] });
		const pipeline = new ApiRequestPipeline({
			getRenderContext: () => renderContext,
			getCacheService: () => null,
			renderPageFailure,
		});
		return { createView, pipeline };
	}

	async function request(
		pipeline: ApiRequestPipeline,
		handler: Parameters<typeof compileApiRoutes>[0][number]['handler'],
		onError?: ErrorHandler<Request, unknown>,
	) {
		const incoming = new Request('http://localhost/api/partial');
		const response = await pipeline.tryHandle(
			incoming,
			compileApiRoutes([{ path: '/api/partial', method: 'GET', handler }]),
			undefined,
			onError,
			createRequestPath('/api/partial').segments,
		);
		return response!;
	}

	const failing = () => {
		throw new Error('boom <b>');
	};

	it.each(['renderPartial', 'renderPartialData'] as const)(
		'answers ctx.%s() with a 500 fragment that names the error in development',
		async (method) => {
			const { createView, pipeline } = await createHandlers();
			const view = createView(failing);

			const response = await request(pipeline, async (ctx) => {
				const result = await ctx[method](view, {});
				return result instanceof Response ? result : ctx.json(result);
			});
			const body = await response.text();

			expect(response.status).toBe(500);
			expect(response.headers.get('content-type')).toContain('text/html');
			expect(body).toContain('boom &lt;b&gt;');
			expect(body).not.toMatch(/<html|<body/);
			expect(renderPageFailure).not.toHaveBeenCalled();
		},
	);

	it('names a thrown value that is not an Error in development', async () => {
		const { createView, pipeline } = await createHandlers();
		const view = createView(() => {
			throw 'plain failure';
		});

		const response = await request(pipeline, (ctx) => ctx.renderPartial(view, {}));

		expect(await response.text()).toContain('plain failure');
	});

	it('passes a Response the view threw through', async () => {
		const { createView, pipeline } = await createHandlers();
		const view = createView(() => {
			throw new Response(null, { status: 302, headers: { Location: '/sign-in' } });
		});

		const response = await request(pipeline, (ctx) => ctx.renderPartial(view, {}));

		expect(response.status).toBe(302);
		expect(response.headers.get('location')).toBe('/sign-in');
	});

	it('leaves the error out of the fragment outside development', async () => {
		vi.stubEnv('NODE_ENV', 'production');
		const { createView, pipeline } = await createHandlers();
		const view = createView(failing);

		const response = await request(pipeline, (ctx) => ctx.renderPartial(view, {}));

		const body = await response.text();

		expect(response.status).toBe(500);
		expect(body).toContain('role="alert"');
		expect(body).not.toContain('boom');
	});

	it('lets app.onError answer a PartialRenderError with its own partial and status', async () => {
		const { createView, pipeline } = await createHandlers();
		const view = createView(failing);
		const fallback = createView(({ message }) => `<p>${message}</p>`);
		let received: unknown;

		const response = await request(
			pipeline,
			(ctx) => ctx.renderPartial(view, {}),
			async (error, ctx) => {
				received = error;
				return ctx.renderPartial(fallback, { message: 'custom' }, { status: 503 });
			},
		);

		expect(received).toBeInstanceOf(PartialRenderError);
		expect(received).toBeInstanceOf(PageRenderError);
		expect(response.status).toBe(503);
		expect(await response.text()).toBe('<p>custom</p>');
	});

	it('passes an HttpError the view threw through', async () => {
		const { createView, pipeline } = await createHandlers();
		const view = createView(() => {
			throw HttpError.NotFound('No such comment');
		});

		const response = await request(pipeline, (ctx) => ctx.renderPartial(view, {}));

		expect(response.status).toBe(404);
		expect(await response.json()).toMatchObject({ error: 'No such comment' });
	});

	it('still answers a failed ctx.render() with the 500 page', async () => {
		const { createView, pipeline } = await createHandlers();
		const view = createView(failing);

		const response = await request(pipeline, (ctx) => ctx.render(view, {}));

		expect(await response.text()).toBe('<html>500 page</html>');
		expect(renderPageFailure).toHaveBeenCalledOnce();
	});
});
