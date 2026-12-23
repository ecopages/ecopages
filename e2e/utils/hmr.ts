import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { expect, type ConsoleMessage, type Page } from '@playwright/test';

const isHmrConnectedMessage = (message: ConsoleMessage) =>
	message.type() === 'log' && message.text() === '[ecopages] HMR Connected';

/** @remarks Start waiting before navigation. The HMR client logs this message from the WebSocket open handler. */
export async function waitForHmrConnected(page: Page, timeout?: number): Promise<void> {
	await page.waitForEvent('console', { predicate: isHmrConnectedMessage, timeout });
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

/**
 * Follows the HMR batches the page receives, and returns a function that saves files and waits for the batch of each.
 *
 * @remarks
 * Start it before navigation. A file that already holds its source is not written, so the function restores the
 * originals after a test that edited some of them, or none.
 *
 * A save reaches the dev server after the watcher's debounce. A page loaded before that names module versions the
 * save then retires, so the server refuses them with `409` and the page reloads to recover, which loses a click or
 * the state of a component. Waiting for the batch keeps a restored file out of the page the next test loads.
 *
 * The server drops the events of a batch nobody listens to, so the files are written once the document on screen has
 * connected. A page the server told to reload is not connected until the new document is.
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
	page.on('request', (request) => {
		if (request.isNavigationRequest() && request.frame() === page.mainFrame()) connected = false;
	});
	page.on('console', (message) => {
		if (isHmrConnectedMessage(message)) connected = true;
	});
	page.on('websocket', (socket) =>
		socket.on('framereceived', (frame) => {
			const event: { type?: string; batch?: number; reason?: string } = JSON.parse(String(frame.payload));
			latestBatch = Math.max(latestBatch, event.batch ?? 0);
			if (event.type === 'css-update') stylesheetUpdates += 1;
			if (event.type === 'reload' && event.reason !== 'outdated-build') {
				reloads += 1;
				connected = false;
			}
		}),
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
		const stylesheets = changed.filter(([file]) => isStylesheet(file));
		if (stylesheets.length > 1) throw new Error('Save one stylesheet per call; see trackHmrBatches().');
		for (const [file, source] of [...changed.filter(([file]) => !isStylesheet(file)), ...stylesheets]) {
			await save(file, source);
		}
	};
}
