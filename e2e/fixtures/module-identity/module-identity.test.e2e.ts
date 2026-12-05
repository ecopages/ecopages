import { expect, test } from '../../app-fixture';

type ConsumerState = {
	consumer: string;
	evaluations: number;
	storeId: string;
	counter: number;
	httpErrorId: string;
};

function readDynamicState(html: string): ConsumerState {
	const match = html.match(/<pre id="state">([^<]*)<\/pre>/);
	if (!match?.[1]) throw new Error(`The Dynamic Page did not render its state:\n${html.slice(0, 500)}`);
	return JSON.parse(match[1].replaceAll('&quot;', '"').replaceAll('&#34;', '"')) as ConsumerState;
}

test.describe('one instance of a server module per app process', () => {
	test('app.ts, a Dynamic Page and two Endpoints share one instance and one class', async ({ request, baseURL }) => {
		const states: ConsumerState[] = [
			await (await request.get('/explicit')).json(),
			readDynamicState(await (await request.get('/dynamic')).text()),
			await (await request.get('/api/a')).json(),
			await (await request.get('/api/b')).json(),
		];

		expect(states.map((state) => state.evaluations)).toEqual([1, 1, 1, 1]);
		expect(new Set(states.map((state) => state.storeId)).size).toBe(1);
		expect(new Set(states.map((state) => state.httpErrorId)).size).toBe(1);

		const post = await request.post('/api/a', { headers: { origin: baseURL ?? '' } });
		expect(post.status()).toBe(200);
		expect(readDynamicState(await (await request.get('/dynamic')).text()).counter).toBe(1);
	});
});

type SharedViewState = { evaluations: number; instanceId: string };

function readSharedView(html: string): SharedViewState {
	const match = html.match(/<pre id="shared-view">([^<]*)<\/pre>/);
	if (!match?.[1]) throw new Error(`The shared view did not render:\n${html.slice(0, 500)}`);
	return JSON.parse(match[1].replaceAll('&quot;', '"').replaceAll('&#34;', '"')) as SharedViewState;
}

test.describe('a view imported from a handler file', () => {
	test('renders through the handler and through a Page that imports the same view, from one module', async ({
		request,
	}) => {
		const handlerResponse = await request.get('/handler-view');
		const pageResponse = await request.get('/shared');
		expect(handlerResponse.status()).toBe(200);
		expect(pageResponse.status()).toBe(200);
		const viaHandler = readSharedView(await handlerResponse.text());
		const viaPage = readSharedView(await pageResponse.text());

		expect(viaHandler.instanceId).toBe(viaPage.instanceId);
		expect([viaHandler.evaluations, viaPage.evaluations]).toEqual([1, 1]);
	});
});

function readBarrelView(html: string): SharedViewState {
	const match = html.match(/<pre id="barrel-view">([^<]*)<\/pre>/);
	if (!match?.[1]) throw new Error(`The barrel view did not render:\n${html.slice(0, 500)}`);
	return JSON.parse(match[1].replaceAll('&quot;', '"').replaceAll('&#34;', '"')) as SharedViewState;
}

test.describe('a view a barrel re-exports to a handler and a Page', () => {
	/**
	 * @remarks
	 * Under `ecopages dev` the Page joins the graph on its first request. The barrel, which `app.ts`'s graph imports
	 * the view through as a View Reference, must then import the real view, so the dev child restarts once and
	 * answers 503 meanwhile; the next start builds the barrel shared from the outset. A production start built the
	 * barrel shared, so it answers 200 at once.
	 */
	test('renders through both, from one module', async ({ request, appOptions }) => {
		expect((await request.get('/barrel-handler')).status()).toBe(200);
		if (appOptions?.serve !== 'moved-start') {
			const triggering = await request.get('/barrel');
			expect(triggering.status(), 'the request that triggers the restart receives its 503').toBe(503);
		}
		await expect
			.poll(async () => (await request.get('/barrel').catch(() => undefined))?.status(), { timeout: 60_000 })
			.toBe(200);

		const handlerResponse = await request.get('/barrel-handler');
		const pageResponse = await request.get('/barrel');
		expect(handlerResponse.status()).toBe(200);
		expect(pageResponse.status()).toBe(200);
		const viaHandler = readBarrelView(await handlerResponse.text());
		const viaPage = readBarrelView(await pageResponse.text());

		expect(viaHandler.instanceId).toBe(viaPage.instanceId);
		expect([viaHandler.evaluations, viaPage.evaluations]).toEqual([1, 1]);
	});
});

type CoreIdentity = { ecoId: string; renderContextId: string };

function readCorePage(html: string): CoreIdentity & { renderIntegration: string | null } {
	const match = html.match(/<pre id="core">([^<]*)<\/pre>/);
	if (!match?.[1]) throw new Error(`The core identity Page did not render:\n${html.slice(0, 500)}`);
	return JSON.parse(match[1].replaceAll('&quot;', '"').replaceAll('&#34;', '"')) as CoreIdentity & {
		renderIntegration: string | null;
	};
}

test.describe('one core per app process', () => {
	test('app.ts, a Page and an Endpoint import one core, whose render context the Page renders under', async ({
		request,
	}) => {
		const explicit = (await (await request.get('/explicit-core')).json()) as CoreIdentity;
		const page = readCorePage(await (await request.get('/core-identity')).text());
		const endpoint = (await (await request.get('/api/core-identity')).json()) as CoreIdentity;

		expect(page.ecoId).toBe(explicit.ecoId);
		expect(endpoint.ecoId).toBe(explicit.ecoId);
		expect(page.renderContextId).toBe(explicit.renderContextId);
		expect(endpoint.renderContextId).toBe(explicit.renderContextId);
		expect(page.renderIntegration).toBe('kitajs');
	});
});
