import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { path } from '@ecopages/file-system/path';
import { afterEach, expect, test } from 'vitest';

const repoRoot = path.fromFileUrl(new URL('../../../../../../', import.meta.url));
const cliPath = path.join(repoRoot, 'packages/ecopages/bin/cli.js');
let appDir: string | undefined;

afterEach(() => {
	if (appDir) rmSync(appDir, { recursive: true, force: true });
	appDir = undefined;
});

/**
 * A preload that runs before the CLI's and resolves a module in the folder of the placeholder entry, as Node 26
 * resolves the main module, through that folder, before any `--import` runs.
 *
 * @remarks
 * Node caches the real path of every folder it resolves a module through, so once the server graph preload links the
 * folder to the graph, the entry still resolves through the cached path, in the temporary folder, where no
 * `node_modules` holds the app's packages.
 */
const resolveEntryFolderFirst = [
	"import { writeFileSync } from 'node:fs';",
	"import { dirname, join } from 'node:path';",
	"import { pathToFileURL } from 'node:url';",
	'const entry = process.env.ECOPAGES_SERVER_GRAPH_ENTRY;',
	'if (entry) {',
	"\tconst probe = join(dirname(entry), 'resolved-first.mjs');",
	"\twriteFileSync(probe, 'export {};');",
	'\tawait import(pathToFileURL(probe).href);',
	'}',
].join('\n');

test(
	'ecopages build runs the server graph when the runtime resolved the entry folder before the preload linked it',
	{ timeout: 120_000 },
	() => {
		appDir = path.fromNative(mkdtempSync(path.join(repoRoot, '.server-graph-entry-')));
		symlinkSync(path.join(repoRoot, 'node_modules/.pnpm/node_modules'), path.join(appDir, 'node_modules'), 'dir');
		mkdirSync(path.join(appDir, 'src/pages'), { recursive: true });
		mkdirSync(path.join(appDir, 'src/includes'), { recursive: true });
		writeFileSync(
			path.join(appDir, 'eco.config.ts'),
			[
				"import { defineConfig } from '@ecopages/core/config';",
				"import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';",
				'export default defineConfig({ integrations: [ecopagesJsxPlugin()] });',
			].join('\n'),
		);
		writeFileSync(
			path.join(appDir, 'app.ts'),
			[
				"import { createApp } from '@ecopages/core/create-app';",
				'const app = await createApp();',
				'await app.start();',
			].join('\n'),
		);
		writeFileSync(
			path.join(appDir, 'src/pages/index.tsx'),
			[
				"import { eco } from '@ecopages/core';",
				"export default eco.page({ render: () => '<main>home</main>' });",
			].join('\n'),
		);
		writeFileSync(
			path.join(appDir, 'src/includes/html.tsx'),
			[
				"import type { HtmlTemplateProps } from '@ecopages/core';",
				"import { eco } from '@ecopages/core';",
				'export default eco.html({ render: ({ children }: HtmlTemplateProps) => `<html><body>${children}</body></html>` });',
			].join('\n'),
		);
		const preload = path.join(appDir, 'resolve-entry-folder-first.mjs');
		writeFileSync(preload, resolveEntryFolderFirst);

		const build = spawnSync(process.execPath, [cliPath, 'build', '--runtime', 'node'], {
			cwd: appDir,
			env: {
				...process.env,
				VITEST: '',
				NODE_ENV: 'production',
				NODE_OPTIONS: `--import ${path.toFileUrl(preload).href}`,
			},
			encoding: 'utf8',
			timeout: 90_000,
		});

		expect(build.error).toBeUndefined();
		expect(`${build.stdout}${build.stderr}`).not.toContain('ERR_MODULE_NOT_FOUND');
		expect(build.status).toBe(0);
		expect(existsSync(path.join(appDir, 'dist/client/index.html'))).toBe(true);
	},
);
