import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { copyFixtureApp } from '../../../packages/core/__fixtures__/app/copy-fixture-app.ts';

const cliPath = fileURLToPath(new URL('../../../packages/ecopages/bin/cli.js', import.meta.url));

function build(appDir: string) {
	const { status, stdout, stderr } = spawnSync(process.execPath, [cliPath, 'build', '--runtime', 'node'], {
		cwd: appDir,
		env: { ...process.env, VITEST: '', NODE_ENV: 'production' },
		encoding: 'utf8',
		timeout: 240_000,
	});
	return { status, output: `${stdout}\n${stderr}` };
}

describe('Imports of a hydrated React Page in a production build', () => {
	const copies: string[] = [];
	let clientDir: string;
	let browserCode: string;

	beforeAll(() => {
		const appDir = copyFixtureApp(import.meta.dirname);
		copies.push(appDir);
		const { status, output } = build(appDir);
		expect(status, output).toBe(0);
		clientDir = path.join(appDir, 'dist', 'client');
		browserCode = readdirSync(clientDir, { recursive: true, encoding: 'utf8' })
			.filter((file) => file.endsWith('.js'))
			.map((file) => readFileSync(path.join(clientDir, file), 'utf8'))
			.join('\n');
	}, 300_000);

	afterAll(() => {
		for (const copy of copies) rmSync(copy, { recursive: true, force: true });
	});

	it('ships what render uses', () => {
		expect(browserCode).toContain('data-counter-label');
		expect(browserCode).toContain('formatted-year');
	});

	it('keeps a side-effect import, which has no binding that could show whether render needs it', () => {
		expect(browserCode).toContain('analytics-side-effect');
	});

	it('drops the server export of a module render uses, and its Node import', () => {
		expect(browserCode).not.toContain('server-secret.txt');
		expect(browserCode).not.toContain('readFileSync');
		expect(browserCode).not.toContain('node:fs');
	});

	it('renders what props read from a file', () => {
		const html = readFileSync(path.join(clientDir, 'server-read', 'index.html'), 'utf8');
		expect(html).toContain('data-counter-label="@ecopages/e2e-react-import-pruning-app"');
	});

	it('fails the build when render reaches a Node import', () => {
		const appDir = copyFixtureApp(import.meta.dirname);
		copies.push(appDir);
		writeFileSync(
			path.join(appDir, 'src/pages/reachable-read.tsx'),
			`import { readFileSync } from 'node:fs';
import { eco } from '@ecopages/core';
import { Counter } from '../components/counter';

const source = readFileSync('package.json', 'utf8');

export default eco.page({
	render: () => <Counter label={source} />,
});
`,
		);

		const { status, output } = build(appDir);

		expect(status).not.toBe(0);
		expect(output).toContain('node:fs');
		expect(output).toContain('reachable-read.tsx');
	}, 300_000);
});
