import { setImmediate as nextTask } from 'node:timers/promises';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { eco, type EcoComponent, type EcoPageFile, type HtmlTemplateProps } from '@ecopages/core';
import { createTestAppConfig } from '@ecopages/testing';
import { html } from 'lit';
import { ClientDisconnectedError } from '../../../../core/src/errors/client-disconnected-error.ts';
import { appLogger } from '../../../../core/src/global/app-logger.ts';
import {
	RENDER_TIME_LIMIT_MS,
	RenderTimeLimitError,
} from '../../../../core/src/route-renderer/orchestration/streaming/render-lifetime.ts';
import { ensureLitDomShim } from '../dom-shim.ts';
import { LitRenderer } from '../lit-renderer.ts';
import { LitPlugin } from '../lit.plugin.ts';

ensureLitDomShim();

const appConfig = await createTestAppConfig({ integrations: [new LitPlugin()] });
const file = `${appConfig.rootDir}/src/pages/page.lit.ts`;

class LateContentLitRenderer extends LitRenderer {
	protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
		return (async ({ children }) => `<html><body>${children}</body></html>`) as EcoComponent<HtmlTemplateProps>;
	}
}

/** Renders a Page as a request does, which leaves when `client` aborts. */
function execute(render: () => unknown, options: object, client = new AbortController()) {
	const renderer = new LateContentLitRenderer({
		appConfig,
		assetResolver: { processDependencies: async () => [] } as never,
		resolvedIntegrationDependencies: [],
	});
	const Page = eco.page({
		integration: 'lit',
		identity: { id: 'page', file, integration: 'lit' },
		render,
		...options,
	} as unknown as Parameters<typeof eco.page>[0]);
	return renderer.execute({
		file,
		pageModule: { default: Page } as unknown as EcoPageFile,
		request: new Request('http://localhost/page'),
		signal: client.signal,
	});
}

const never = () => new Promise<never>(() => {});

const dynamic = { cache: 'dynamic' };

afterEach(() => {
	vi.useRealTimers();
	vi.restoreAllMocks();
});

describe('a Lit render that waits for its content', () => {
	it.each([
		['an async Page', never, dynamic],
		['a promise in a template', () => html`<p>${never()}</p>`, dynamic],
		['a Page that asks to stream', never, { cache: 'dynamic', stream: true }],
		['a Page whose HTML is cached', never, { cache: 'static' }],
	])('fails at the time limit for %s', async (_label, render, options) => {
		vi.useFakeTimers();
		vi.spyOn(appLogger, 'warn').mockImplementation(() => appLogger);
		const started = Promise.withResolvers<void>();
		const rendering = execute(() => {
			started.resolve();
			return render();
		}, options);
		const failure = expect(rendering).rejects.toMatchObject({ cause: expect.any(RenderTimeLimitError) });

		await started.promise;
		await vi.advanceTimersByTimeAsync(RENDER_TIME_LIMIT_MS + 1);

		await failure;
	});

	it('stops when the client leaves', async () => {
		const client = new AbortController();
		const started = Promise.withResolvers<void>();
		const reason = new ClientDisconnectedError();
		const rendering = execute(
			() => {
				started.resolve();
				return never();
			},
			dynamic,
			client,
		);
		await started.promise;

		client.abort(reason);

		await expect(rendering).rejects.toMatchObject({ cause: reason });
	});

	it('goes on after the client left when its HTML is cached', async () => {
		const client = new AbortController();
		const content = Promise.withResolvers<string>();
		const started = Promise.withResolvers<void>();
		const rendering = execute(
			() => {
				started.resolve();
				return html`<p>${content.promise}</p>`;
			},
			{ cache: 'static' },
			client,
		);
		await started.promise;
		await nextTask();
		await nextTask();

		client.abort(new ClientDisconnectedError());
		await nextTask();
		content.resolve('ready');

		expect(await new Response((await rendering).body as BodyInit).text()).toContain('ready');
	});
});
