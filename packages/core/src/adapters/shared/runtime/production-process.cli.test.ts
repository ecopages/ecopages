import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { path } from '@ecopages/file-system/path';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';

const repoRoot = path.fromFileUrl(new URL('../../../../../../', import.meta.url));
const cliPath = path.join(repoRoot, 'packages/ecopages/bin/cli.js');

const APP_FILES: Record<string, string> = {
	'eco.config.ts': `
import { defineConfig } from '@ecopages/core/config';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
export default defineConfig({
	integrations: [ecopagesJsxPlugin()],
	serverFiles: ['src/data.json', 'certs/ca.pem'],
	build: { standalone: false },
});
`,
	'app.ts': `
import { createApp } from '@ecopages/core/create-app';
import { readFiles } from './src/lib/files.ts';
if (process.env.TEST_HOLD_OPEN) setInterval(() => {}, 1000);
const app = await createApp({ serverOptions: { hostname: 'localhost', port: Number(process.env.TEST_PORT) } });
app.get('/api/files', async (ctx) => ctx.response.json(readFiles()));
await app.start();
`,
	'src/lib/files.ts': `
import { readFileSync } from 'node:fs';
const read = (url: URL) => readFileSync(url, 'utf8');
export const readFiles = () => ({
	note: read(new URL('../assets/note.txt', import.meta.url)),
	bare: read(new URL('data.json?v=1', import.meta.url)),
	declared: read(new URL('../../certs/ca.pem', import.meta.url)),
	search: new URL('data.json?v=1', import.meta.url).search,
});
`,
	'src/assets/note.txt': 'the note',
	'certs/ca.pem': 'the certificate',
	'src/data.json': 'declared in serverFiles',
	'src/lib/data.json': 'beside the module',
	'src/pages/index.tsx': `
import { eco } from '@ecopages/core';
export default eco.page({ render: () => '<main>home</main>' });
`,
	'src/includes/html.tsx': `
import type { HtmlTemplateProps } from '@ecopages/core';
import { eco } from '@ecopages/core';
export default eco.html({ render: ({ children }: HtmlTemplateProps) => \`<html><body>\${children}</body></html>\` });
`,
};

let appDir: string;
const running = new Set<ChildProcess>();

async function freePort(): Promise<number> {
	const probe = createServer().listen(0);
	await once(probe, 'listening');
	const { port } = probe.address() as AddressInfo;
	probe.close();
	await once(probe, 'close');
	return port;
}

function launch(command: 'build' | 'start', env: Record<string, string>) {
	const child = spawn(process.execPath, [cliPath, command, '--runtime', 'node'], {
		cwd: appDir,
		env: { ...process.env, VITEST: '', NODE_ENV: 'production', ...env },
		detached: process.platform !== 'win32',
		stdio: ['ignore', 'pipe', 'pipe'],
	});
	running.add(child);
	let output = '';
	for (const stream of [child.stdout, child.stderr]) stream.on('data', (chunk) => (output += String(chunk)));
	return {
		child,
		async printed(text: string) {
			await expect.poll(() => output, { timeout: 60_000, interval: 25 }).toContain(text);
		},
	};
}

/** Ends the CLI and the process it started. */
function endProcessTree({ pid, exitCode }: ChildProcess): void {
	if (pid === undefined || exitCode !== null) return;
	if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(pid), '/t', '/f']);
	else process.kill(-pid, 'SIGKILL');
}

beforeAll(() => {
	appDir = path.fromNative(mkdtempSync(path.join(repoRoot, '.production-process-')));
	symlinkSync(path.join(repoRoot, 'node_modules/.pnpm/node_modules'), path.join(appDir, 'node_modules'), 'dir');
	for (const [name, content] of Object.entries(APP_FILES)) {
		mkdirSync(path.dirname(path.join(appDir, name)), { recursive: true });
		writeFileSync(path.join(appDir, name), content);
	}
	const build = spawnSync(process.execPath, [cliPath, 'build', '--runtime', 'node'], {
		cwd: appDir,
		env: { ...process.env, VITEST: '', NODE_ENV: 'production', TEST_PORT: '0' },
		encoding: 'utf8',
		timeout: 90_000,
	});
	expect(build.status, `${build.stdout}${build.stderr}`).toBe(0);
	expect(existsSync(path.join(appDir, 'dist/server/app.mjs'))).toBe(true);
}, 120_000);

afterEach(async () => {
	for (const child of running) {
		const closed = child.exitCode === null ? once(child, 'close') : undefined;
		endProcessTree(child);
		await closed;
	}
	running.clear();
});

afterAll(() => {
	if (appDir) rmSync(appDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

it('serves the files a module names beside its source, not the one serverFiles copies under the same name', async () => {
	const port = await freePort();
	const origin = `http://localhost:${port}`;
	await launch('start', { TEST_PORT: String(port), ECOPAGES_BASE_URL: origin }).printed('running at');

	const response = await fetch(`${origin}/api/files`);

	expect(await response.json()).toEqual({
		note: 'the note',
		bare: 'beside the module',
		declared: 'the certificate',
		search: '?v=1',
	});
}, 60_000);

it('says what keeps the process of a finished build running', async () => {
	const build = launch('build', { TEST_PORT: '0', TEST_HOLD_OPEN: '1' });

	await build.printed('The build is finished, but its process still runs: 1 Timeout is open.');

	expect(build.child.exitCode).toBeNull();
}, 90_000);
