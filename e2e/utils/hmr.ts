import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { expect, type ConsoleMessage, type Page } from '@playwright/test';
import { fetchRoute } from '../base-test';

const isHmrConnectedMessage = (message: ConsoleMessage) =>
	message.type() === 'log' && message.text() === '[ecopages] HMR Connected';

/** @remarks Start waiting before navigation. The HMR client logs this message from the WebSocket open handler. */
export async function waitForHmrConnected(page: Page, timeout?: number): Promise<void> {
	await page.waitForEvent('console', { predicate: isHmrConnectedMessage, timeout });
}

/** Waits until `page` receives an `update` on the next connection it opens. */
export async function waitForHmrUpdate(page: Page): Promise<void> {
	const socket = await page.waitForEvent('websocket');
	await socket.waitForEvent('framereceived', ({ payload }) => String(payload).includes('"type":"update"'));
}

/** Holds each answer for a module that matches `url`, with the bytes it had when the browser asked, until `release()`. */
export async function holdModule(
	page: Page,
	url: string | RegExp,
): Promise<{ requested: Promise<void>; release: () => void }> {
	const requested = Promise.withResolvers<void>();
	const released = Promise.withResolvers<void>();
	await page.route(url, async (route) => {
		const response = await fetchRoute(route);
		requested.resolve();
		await released.promise;
		await route.fulfill({ response });
	});
	return { requested: requested.promise, release: released.resolve };
}

/** Longest wait for the page to connect, and for the dev server to announce a save. */
const HMR_SAVE_TIMEOUT_MS = 25_000;

/**
 * Files to save, each an absolute path with its whole source, or `null` for a file to delete, such as a `Map` of what
 * each file a test edits or creates held before.
 */
export type SourceFiles = Iterable<readonly [file: string, source: string | null]>;

const isStylesheet = (file: string) => file.endsWith('.css');

const readSource = (file: string): string | null => (existsSync(file) ? readFileSync(file, 'utf8') : null);

interface HmrEvent {
	type?: string;
	batch?: number;
	reason?: string;
}

/** Opens a connection to the dev server that served `page`, passes each event it sends to `receive`, and returns its close. */
async function listenToDevServer(page: Page, receive: (event: HmrEvent) => void): Promise<() => void> {
	const url = new URL('/_hmr', page.url());
	url.protocol = 'ws:';
	const socket = new WebSocket(url);
	socket.addEventListener('message', (message) => receive(JSON.parse(String(message.data))));
	await new Promise<void>((resolve, reject) => {
		socket.addEventListener('open', () => resolve(), { once: true });
		socket.addEventListener('error', () => reject(new Error(`No connection to ${url.href}`)), { once: true });
	});
	return () => socket.close();
}

/**
 * Returns a function that saves files and waits until the dev server announced the HMR batch of each.
 *
 * @remarks
 * Start it before navigation. A file that already holds its source is not written, so the function restores the
 * originals after a test that edited some of them, or none.
 *
 * A save reaches the dev server after the watcher's debounce. A page loaded before that names module versions the
 * save then retires, so the server refuses them with `409` and the page reloads to recover, which loses a click or
 * the state of a component. Waiting for the batch keeps a restored file out of the page the next test loads.
 *
 * The function listens on a connection of its own, since the page can miss a batch: an update it cannot apply, such as
 * a script that no longer runs, makes it reload, and the server sends nothing to a page that is between two documents.
 * It still writes the files once the page has connected, so a page that stays open gets the update too.
 *
 * Two announcements have no batch number. The watcher ends a batch that needs a full reload, such as a deleted file
 * or a public file, with a plain `reload`; one with the reason `outdated-build` is about the vendor graph and is not
 * an answer to a save. An edit of a stylesheet that keeps its class map sends a `css-update`, which counts only for a
 * stylesheet, because after any other save the batch still follows it.
 *
 * The files are saved one after the other, each once the batch of the one before it arrived. The watcher can split
 * files saved together over two batches, and the first of them would not say that every file is in place.
 *
 * A stylesheet whose class map changes sends a `css-update` and then a batch, which would pass for the answer to a
 * file saved in between. It is therefore saved last, and a call takes one stylesheet at most.
 */
export function trackHmrBatches(page: Page): (files: SourceFiles) => Promise<void> {
	let connected = false;
	let latestBatch = 0;
	let stylesheetUpdates = 0;
	let reloads = 0;
	const recordBatch = (event: HmrEvent) => {
		latestBatch = Math.max(latestBatch, event.batch ?? 0);
	};
	page.on('request', (request) => {
		if (request.isNavigationRequest() && request.frame() === page.mainFrame()) connected = false;
	});
	page.on('console', (message) => {
		if (isHmrConnectedMessage(message)) connected = true;
	});
	page.on('websocket', (socket) =>
		socket.on('framereceived', (frame) => recordBatch(JSON.parse(String(frame.payload)))),
	);

	const save = async (file: string, source: string | null) => {
		await expect
			.poll(() => connected, { message: 'the page is connected to the dev server', timeout: HMR_SAVE_TIMEOUT_MS })
			.toBe(true);
		const batchBefore = latestBatch;
		const stylesheetUpdatesBefore = stylesheetUpdates;
		const reloadsBefore = reloads;
		if (source === null) rmSync(file);
		else writeFileSync(file, source);
		await expect
			.poll(
				() =>
					latestBatch > batchBefore ||
					reloads > reloadsBefore ||
					(isStylesheet(file) && stylesheetUpdates > stylesheetUpdatesBefore),
				{ message: `the dev server announced the change of ${file}`, timeout: HMR_SAVE_TIMEOUT_MS },
			)
			.toBe(true);
	};

	return async (files) => {
		const changed = [...files].filter(([file, source]) => readSource(file) !== source);
		if (changed.length === 0) return;
		const stylesheets = changed.filter(([file]) => isStylesheet(file));
		if (stylesheets.length > 1) throw new Error('Save one stylesheet per call; see trackHmrBatches().');
		const stopListening = await listenToDevServer(page, (event) => {
			recordBatch(event);
			if (event.type === 'css-update') stylesheetUpdates += 1;
			if (event.type === 'reload' && event.reason !== 'outdated-build') reloads += 1;
		});
		try {
			for (const [file, source] of [...changed.filter(([file]) => !isStylesheet(file)), ...stylesheets]) {
				await save(file, source);
			}
		} finally {
			stopListening();
		}
	};
}
