import { spawn, type ChildProcess } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '../../app-fixture';
import { copyFixtureApp } from '../../../packages/core/__fixtures__/app/copy-fixture-app.ts';
import { removeAppDir, stopProcessTree } from '../../utils/process-tree.ts';

const cliPath = fileURLToPath(new URL('../../../packages/ecopages/bin/cli.js', import.meta.url));
const ERROR_PAGE_HEADER = 'x-ecopages-dev-start-error';

async function freePort(): Promise<number> {
	const probe = createServer();
	await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
	const { port } = probe.address() as AddressInfo;
	await new Promise<void>((resolve) => probe.close(() => resolve()));
	return port;
}

/**
 * `ecopages dev` on a copy of the fixture whose `app.ts` imports a file with a syntax error, so the first child fails
 * while it loads `app.ts`.
 *
 * @remarks
 * The broken file is one `app.ts` imports: dev loads no Page module at startup, so a broken Page alone would not fail
 * the first start.
 */
test.describe('the first dev start fails and recovers on the same port', () => {
	test.skip(({ appOptions }) => appOptions?.serve === 'moved-start', 'Only `ecopages dev` supervises a first start.');

	let appDir: string | undefined;
	let cli: ChildProcess | undefined;

	test.afterEach(async () => {
		if (cli) await stopProcessTree(cli);
		if (appDir) removeAppDir(appDir);
		cli = undefined;
		appDir = undefined;
	});

	test('serves the error, then the app once the file is fixed, and the error page reloads itself', async ({
		browser,
		appOptions,
	}) => {
		test.setTimeout(120_000);
		appDir = copyFixtureApp(import.meta.dirname);
		const stateFile = path.join(appDir, 'src/lib/state.server.ts');
		const source = readFileSync(stateFile, 'utf8');
		writeFileSync(stateFile, `${source}\nexport const broken = ;\n`);
		const port = await freePort();
		const origin = `http://127.0.0.1:${port}`;
		const { NODE_PATH: _inheritedNodePath, ...inheritedEnv } = process.env;
		cli = spawn(
			process.execPath,
			[cliPath, 'dev', '--runtime', appOptions?.runtime ?? 'node', '--port', `${port}`],
			{
				cwd: appDir,
				env: { ...inheritedEnv, VITEST: '', NODE_ENV: 'development', ECOPAGES_HOSTNAME: '127.0.0.1' },
				stdio: ['ignore', 'pipe', 'pipe'],
			},
		);
		let output = '';
		cli.stdout?.on('data', (chunk: Buffer) => (output += chunk.toString()));
		cli.stderr?.on('data', (chunk: Buffer) => (output += chunk.toString()));

		await expect
			.poll(
				async () => {
					const response = await fetch(`${origin}/dynamic`).catch(() => undefined);
					return response?.headers.get(ERROR_PAGE_HEADER) ?? null;
				},
				{ timeout: 60_000, message: `the error page on ${origin}:\n${output}` },
			)
			.toBe('1');
		expect(cli.exitCode, output).toBeNull();
		const errorResponse = await fetch(`${origin}/dynamic`);
		expect(errorResponse.status).toBe(503);
		expect(await errorResponse.text()).toContain('state.server.ts');

		const page = await browser.newPage();
		await page.goto(`${origin}/dynamic`);
		await expect(page.getByRole('heading', { name: 'The dev server failed to start' })).toBeVisible();

		writeFileSync(stateFile, source);

		await expect(page.locator('#state'), output).toBeVisible({ timeout: 60_000 });
		expect(page.url()).toBe(`${origin}/dynamic`);
		const recovered = await fetch(`${origin}/dynamic`);
		expect(recovered.status).toBe(200);
		expect(recovered.headers.get(ERROR_PAGE_HEADER)).toBeNull();
		await page.close();
	});
});
