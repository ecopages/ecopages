import fs from 'node:fs';
import path from 'node:path';
import type { APIRequestContext, Page } from '@playwright/test';
import { expect, test } from '../../../e2e/app-fixture';
import { waitForHmrConnected } from '../../../e2e/utils/hmr';
import { HMR_FULL_RELOAD_ASSERT_TIMEOUT_MS } from './helpers';
import { type StreamingDemo, streamingDemos } from './streaming-tests';

type EditedDemo = {
	demo: StreamingDemo;
	file: string;
	/** Text of the late content that the edits replace. */
	text: string;
};

const demoNamed = (name: string) => streamingDemos.find((demo) => demo.name === name)!;

const edited: readonly EditedDemo[] = [
	{
		demo: demoNamed('Kita'),
		file: 'src/pages/streaming/kita.kita.tsx',
		text: 'Forecast: clear skies over Kamakura',
	},
	{
		demo: demoNamed('React'),
		file: 'src/pages/streaming/react.react.tsx',
		text: 'Report: all stations answered',
	},
	{
		demo: demoNamed('Ecopages JSX'),
		file: 'src/pages/streaming/ecopages-jsx.eco.tsx',
		text: 'Inventory: 12 lanterns in stock',
	},
];

const timeout = HMR_FULL_RELOAD_ASSERT_TIMEOUT_MS;

/** Marks the server process, and returns the check that the same process still answers. */
async function watchForRestart(request: APIRequestContext): Promise<() => Promise<void>> {
	const marker = `gate=${crypto.randomUUID()}&part=process`;
	await request.get(`/streaming/release?${marker}`);
	return async () => {
		expect(await (await request.get(`/streaming/gate?${marker}`)).json()).toEqual({ exists: true });
	};
}

async function openConnected(page: Page, url: string): Promise<void> {
	const connected = waitForHmrConnected(page);
	await page.goto(url);
	await connected;
}

test.describe('Editing a streaming demo page while `ecopages dev` runs @hmr', () => {
	let restore: () => void = () => {};

	test.afterEach(() => restore());

	/** Returns a function that saves the page with its late text replaced, and remembers the original. */
	const editorOf = (appDir: string, { file, text }: EditedDemo) => {
		const target = path.join(appDir, file);
		const original = fs.readFileSync(target, 'utf-8');
		expect(original).toContain(text);
		restore = () => fs.writeFileSync(target, original, 'utf-8');
		return (replacement: string) => fs.writeFileSync(target, original.replace(text, replacement), 'utf-8');
	};

	for (const entry of edited) {
		const { demo, text } = entry;
		const late = `stream-${demo.parts[0]}`;

		test(`shows an edit to the late content of the ${demo.name} demo`, async ({ app, page, request }) => {
			const expectSameProcess = await watchForRestart(request);
			const edit = editorOf(app.dir, entry);
			await openConnected(page, demo.path);
			await expect(page.getByTestId(late)).toContainText(text);

			edit(`${text}, edited`);

			await expect(page.getByTestId(late)).toContainText(`${text}, edited`, { timeout });
			await page.waitForLoadState('load');
			await demo.interact(page);
			await expectSameProcess();
		});

		test(`shows the error of a broken edit to the ${demo.name} demo and recovers once it is fixed`, async ({
			app,
			page,
			request,
		}) => {
			const expectSameProcess = await watchForRestart(request);
			const edit = editorOf(app.dir, entry);
			await openConnected(page, demo.path);
			await expect(page.getByTestId(late)).toContainText(text);
			const errors = page.locator('.eco-dev-toolbar__build-error');

			edit(`${text} {(`);

			await expect(errors.first()).toContainText(path.basename(entry.file), { timeout });

			edit(`${text}, fixed`);

			await expect(errors).toHaveCount(0, { timeout });
			await expect(page.getByTestId(late)).toContainText(`${text}, fixed`, { timeout });
			await page.waitForLoadState('load');
			await demo.interact(page);
			await expectSameProcess();
		});

		/**
		 * @remarks
		 * The held response may carry the content from before the edit: the page's HMR socket connects after it, and
		 * the handshake compares vendor graph versions only. So the edit is expected after a reload.
		 */
		test(`leaves a working page after an edit while the ${demo.name} demo is still rendering`, async ({
			app,
			page,
			request,
		}) => {
			const expectSameProcess = await watchForRestart(request);
			const edit = editorOf(app.dir, entry);
			const gate = crypto.randomUUID();
			await request.get(demo.path);
			const navigation = page.goto(`${demo.path}?gate=${gate}`);
			const held = async () =>
				(await (await request.get(`/streaming/gate?gate=${gate}&part=${demo.parts[0]}`)).json()).exists;
			await expect.poll(held, { timeout }).toBe(true);

			edit(`${text}, edited in flight`);
			await expect
				.poll(async () => (await request.get(demo.path)).text(), { timeout })
				.toContain(`${text}, edited in flight`);
			for (const part of demo.parts) await request.get(`/streaming/release?gate=${gate}&part=${part}`);
			expect((await navigation)!.status()).toBe(200);

			await expect(page.getByTestId(late)).toContainText(text);
			await demo.interact(page);
			await page.reload();
			await expect(page.getByTestId(late)).toContainText(`${text}, edited in flight`, { timeout });
			await demo.interact(page);
			await expectSameProcess();
		});
	}

	test('keeps the fallback of late content an edit makes throw, and recovers once it is fixed', async ({
		app,
		page,
	}) => {
		const target = path.join(app.dir, 'src/pages/streaming/kita.kita.tsx');
		const original = fs.readFileSync(target, 'utf-8');
		restore = () => fs.writeFileSync(target, original, 'utf-8');
		const hold = "await holdContent(query, 'forecast', 800);";
		expect(original).toContain(hold);
		await openConnected(page, '/streaming/kita/');

		fs.writeFileSync(target, original.replace(hold, `${hold}\n	throw new Error('Forecast edit');`), 'utf-8');

		await expect(page.getByTestId('stream-forecast-fallback')).toBeVisible({ timeout });
		await expect(page.getByTestId('stream-tides')).toBeVisible();
		await expect.poll(() => app.getServerOutput()).toContain('Forecast edit');

		restore();

		await expect(page.getByTestId('stream-forecast')).toBeVisible({ timeout });
		await expect(page.getByTestId('stream-forecast-fallback')).toHaveCount(0);
	});
});
