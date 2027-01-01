import { spawnSync } from 'node:child_process';
import { mkdtempSync, realpathSync, symlinkSync } from 'node:fs';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { afterEach, expect, test } from 'vitest';
import { withStartedServer } from '../adapters/started-server.test-fixtures.ts';

const repoRoot = path.fromFileUrl(new URL('../../../../', import.meta.url));
const cliPath = path.join(repoRoot, 'packages/ecopages/bin/cli.js');
const env = {
	...process.env,
	VITEST: '',
	NODE_ENV: 'production',
	ECOPAGES_HOSTNAME: '127.0.0.1',
	ECOPAGES_BASE_URL: 'http://127.0.0.1',
};
let appDir: string | undefined;

afterEach(() => {
	if (appDir) fileSystem.remove(appDir);
	appDir = undefined;
});

test.each(['src/views/notes.html', 'src/pages/_notes.html'])(
	'builds and serves the module script of the view %s',
	{ timeout: 180_000 },
	async (view) => {
		const root = path.fromNative(realpathSync(mkdtempSync(path.join(repoRoot, '.html-view-script-'))));
		appDir = root;
		symlinkSync(path.join(repoRoot, 'node_modules/.pnpm/node_modules'), path.join(root, 'node_modules'), 'dir');
		const files = {
			'eco.config.ts': [
				"import { defineConfig } from '@ecopages/core/config';",
				'export default defineConfig({});',
			],
			'app.ts': [
				"import { createApp } from '@ecopages/core/create-app';",
				`import Notes from './${view}';`,
				'const app = await createApp();',
				"app.static('/notes', Notes);",
				"app.get('/full', (ctx) => ctx.render(Notes, {}));",
				"app.get('/fragment', (ctx) => ctx.renderPartial(Notes, {}));",
				'await app.start();',
			],
			[view]: ['<main>notes</main>', '<script type="module" src="./notes.script.ts"></script>'],
			[path.join(path.dirname(view), 'notes.script.ts')]: ["document.title = 'from-the-view-script';"],
		};
		for (const [file, lines] of Object.entries(files)) fileSystem.write(path.join(root, file), lines.join('\n'));

		const build = spawnSync(process.execPath, [cliPath, 'build', '--runtime', 'node'], {
			cwd: root,
			env,
			encoding: 'utf8',
			timeout: 90_000,
		});

		expect(build.status, `${build.stdout}${build.stderr}`).toBe(0);
		const client = path.join(root, 'dist/client');
		const html = fileSystem.readFileSync(path.join(client, 'notes/index.html')).toString();
		const url = /<script type="module" src="([^"]+)"/.exec(html)?.[1];
		expect(url, html).toBeDefined();
		expect(fileSystem.readFileSync(path.join(client, url!)).toString()).toContain('from-the-view-script');

		fileSystem.remove(path.join(root, 'src'));
		await withStartedServer(
			process.execPath,
			[cliPath, 'start', '--runtime', 'node'],
			{ cwd: root, env },
			async ({ origin }) => {
				for (const route of ['/full', '/fragment']) {
					const response = await fetch(new URL(route, origin));
					const body = await response.text();
					expect(response.status, body).toBe(200);
					expect(body).toContain(`src="${url}"`);
				}
			},
		);
	},
);
