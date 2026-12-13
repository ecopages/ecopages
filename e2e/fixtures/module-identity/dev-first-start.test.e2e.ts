import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '../../app-fixture';
import { copyFixtureApp } from '../../../packages/core/__fixtures__/app/copy-fixture-app.ts';
import { removeAppDir, stopProcessTree } from '../../utils/process-tree.ts';
import { reservePort, spawnServer, waitForResponse, type ServerProcess } from '../../utils/server-process.ts';

const cliPath = fileURLToPath(new URL('../../../packages/ecopages/bin/cli.js', import.meta.url));
const ERROR_PAGE_HEADER = 'x-ecopages-dev-start-error';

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
	let cli: ServerProcess | undefined;

	test.afterEach(async () => {
		if (cli) await stopProcessTree(cli.child);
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
		const port = await reservePort();
		const origin = `http://127.0.0.1:${port}`;
		const { NODE_PATH: _inheritedNodePath, ...inheritedEnv } = process.env;
		cli = spawnServer(
			process.execPath,
			[cliPath, 'dev', '--runtime', appOptions?.runtime ?? 'node', '--port', `${port}`],
			{
				cwd: appDir,
				env: { ...inheritedEnv, VITEST: '', NODE_ENV: 'development', ECOPAGES_HOSTNAME: '127.0.0.1' },
			},
		);
		const output = cli.output;

		const errorResponse = await waitForResponse(cli, `${origin}/dynamic`, {
			ready: (response) => response.headers.get(ERROR_PAGE_HEADER) === '1',
		});
		expect(cli.hasEnded(), output()).toBe(false);
		expect(errorResponse.status).toBe(503);
		expect(await errorResponse.text()).toContain('state.server.ts');

		const page = await browser.newPage();
		await page.goto(`${origin}/dynamic/`);
		await expect(page.getByRole('heading', { name: 'The dev server failed to start' })).toBeVisible();

		writeFileSync(stateFile, source);

		await expect(page.locator('#state'), output()).toBeVisible({ timeout: 60_000 });
		expect(page.url()).toBe(`${origin}/dynamic/`);
		const recovered = await fetch(`${origin}/dynamic/`);
		expect(recovered.status).toBe(200);
		expect(recovered.headers.get(ERROR_PAGE_HEADER)).toBeNull();
		await page.close();
	});
});
