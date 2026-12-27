import { expect, type Page } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** The files of the build in `appDir` whose name `matches`, such as scripts and source maps, by file name. */
export function browserFiles(appDir: string, matches: RegExp): Map<string, string> {
	const clientDir = path.join(appDir, 'dist/client');
	const files = readdirSync(clientDir, { recursive: true, encoding: 'utf8' }).filter((file) => matches.test(file));
	return new Map(files.map((file) => [file, readFileSync(path.join(clientDir, file), 'utf8')]));
}

export const browserScripts = (appDir: string): Map<string, string> => browserFiles(appDir, /\.m?js$/);

/** Text of the demo's server code, some of it in files that import `node:crypto` or a `.server` module themselves. */
export const SERVER_ONLY_TEXT = [
	'DATABASE_MODULE_MARKER',
	'Delivery ',
	'demo-user=(',
	'randomUUID().slice',
	'RECEIPT_KEY_LITERAL',
	'REPORT_KEY_LITERAL',
	'RECEIPT_NUMBER_FROM_THE_SERVER',
];

/** Marks the server's elements before any script runs, and collects what the page reports. */
export async function watch(page: Page): Promise<string[]> {
	const problems: string[] = [];
	page.on('pageerror', (error) => problems.push(error.message));
	page.on('console', (message) => {
		if (['error', 'warning'].includes(message.type())) problems.push(message.text());
	});
	await page.addInitScript(() => {
		document.addEventListener('DOMContentLoaded', () => {
			for (const element of document.querySelectorAll('[data-part], [data-part] li')) {
				(element as Element & { fromServer?: boolean }).fromServer = true;
			}
		});
	});
	return problems;
}

export async function hydrate(page: Page): Promise<void> {
	const counter = page.getByTestId('counter');
	await expect(async () => {
		await counter.click();
		await expect(counter).not.toHaveText('Clicked 0 times', { timeout: 200 });
	}).toPass();
}

export const connectionOf = async (page: Page) =>
	/DATABASE_MODULE_MARKER [0-9a-f]{8}/.exec((await page.textContent('body')) ?? '')?.[0];

/** The path the browser build gave a function, read from the script that calls it. */
export function pathOf(appDir: string, name: string): string {
	const pattern = new RegExp(`["'\`]([0-9a-f]{16})["'\`],\\s*["'\`]${name}["'\`]`);
	for (const code of browserScripts(appDir).values()) {
		const id = pattern.exec(code)?.[1];
		if (id) return `/_eco/server/${id}`;
	}
	throw new Error(`No script calls ${name}.`);
}
