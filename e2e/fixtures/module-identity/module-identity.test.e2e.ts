import { expect, test } from '../../app-fixture';

type ConsumerState = {
	consumer: string;
	evaluations: number;
	storeId: string;
	counter: number;
	sameStoreAsApp: boolean;
	appStoreIsStore: boolean;
	httpErrorSameAsApp: boolean;
};

function readDynamicState(html: string): ConsumerState {
	const match = html.match(/<pre id="state">([^<]*)<\/pre>/);
	if (!match?.[1]) throw new Error(`The Dynamic Page did not render its state:\n${html.slice(0, 500)}`);
	return JSON.parse(match[1].replaceAll('&quot;', '"').replaceAll('&#34;', '"')) as ConsumerState;
}

test.describe('one instance of a server module per app process', () => {
	test.fail(
		({ appOptions }) => appOptions?.serve !== 'moved-start',
		'Development still loads app.ts and each route as separate module copies until the dev server graph lands.',
	);

	test('app.ts, a Dynamic Page and two Endpoints share one instance and one class', async ({ request, baseURL }) => {
		const states: ConsumerState[] = [
			await (await request.get('/explicit')).json(),
			readDynamicState(await (await request.get('/dynamic')).text()),
			await (await request.get('/api/a')).json(),
			await (await request.get('/api/b')).json(),
		];

		expect(states.map((state) => state.evaluations)).toEqual([1, 1, 1, 1]);
		expect(new Set(states.map((state) => state.storeId)).size).toBe(1);
		expect(states.every((state) => state.sameStoreAsApp && state.appStoreIsStore)).toBe(true);
		expect(states.every((state) => state.httpErrorSameAsApp)).toBe(true);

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
		appOptions,
	}) => {
		const handlerResponse = await request.get('/handler-view');
		const pageResponse = await request.get('/shared');
		expect(handlerResponse.status()).toBe(200);
		expect(pageResponse.status()).toBe(200);
		const viaHandler = readSharedView(await handlerResponse.text());
		const viaPage = readSharedView(await pageResponse.text());

		if (appOptions?.serve === 'moved-start') {
			expect(viaHandler.instanceId).toBe(viaPage.instanceId);
			expect([viaHandler.evaluations, viaPage.evaluations]).toEqual([1, 1]);
		}
	});
});

function readBarrelView(html: string): SharedViewState {
	const match = html.match(/<pre id="barrel-view">([^<]*)<\/pre>/);
	if (!match?.[1]) throw new Error(`The barrel view did not render:\n${html.slice(0, 500)}`);
	return JSON.parse(match[1].replaceAll('&quot;', '"').replaceAll('&#34;', '"')) as SharedViewState;
}

test.describe('a view a barrel re-exports to a handler and a Page', () => {
	test('renders through both, from one module', async ({ request, appOptions }) => {
		const handlerResponse = await request.get('/barrel-handler');
		const pageResponse = await request.get('/barrel');
		expect(handlerResponse.status()).toBe(200);
		expect(pageResponse.status()).toBe(200);
		const viaHandler = readBarrelView(await handlerResponse.text());
		const viaPage = readBarrelView(await pageResponse.text());

		if (appOptions?.serve === 'moved-start') {
			expect(viaHandler.instanceId).toBe(viaPage.instanceId);
			expect([viaHandler.evaluations, viaPage.evaluations]).toEqual([1, 1]);
		}
	});
});
