import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, symlinkSync } from 'node:fs';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { afterEach, expect, test } from 'vitest';

const repoRoot = path.fromFileUrl(new URL('../../../../', import.meta.url));
const cliPath = path.join(repoRoot, 'packages/ecopages/bin/cli.js');
let appDir: string | undefined;

afterEach(() => {
	if (appDir) fileSystem.remove(appDir);
	appDir = undefined;
});

test('ecopages build fails for a script src whose package file links to a denied one', { timeout: 120_000 }, () => {
	const root = path.fromNative(realpathSync(mkdtempSync(path.join(repoRoot, '.denied-script-src-'))));
	appDir = root;
	symlinkSync(path.join(repoRoot, 'node_modules/.pnpm/node_modules'), path.join(root, 'node_modules'), 'dir');
	const files = {
		'eco.config.ts': [
			"import { defineConfig } from '@ecopages/core/config';",
			"import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';",
			'export default defineConfig({ integrations: [ecopagesJsxPlugin()] });',
		],
		'app.ts': [
			"import { createApp } from '@ecopages/core/create-app';",
			'const app = await createApp();',
			'await app.start();',
		],
		'src/includes/html.tsx': [
			"import type { HtmlTemplateProps } from '@ecopages/core';",
			"import { eco } from '@ecopages/core';",
			'export default eco.html({ render: ({ children }: HtmlTemplateProps) => `<html><head></head><body>${children}</body></html>` });',
		],
		'src/pages/index.tsx': [
			"import { eco } from '@ecopages/core';",
			"export default eco.page({ dependencies: { scripts: ['denied-kit'] }, render: () => '<main>home</main>' });",
		],
		'src/node_modules/denied-kit/package.json': [
			'{ "name": "denied-kit", "version": "1.0.0", "type": "module", "exports": "./link.js" }',
		],
		'src/node_modules/denied-kit/production.js': ["console.log('the-secret');"],
	};
	for (const [file, lines] of Object.entries(files)) fileSystem.write(path.join(root, file), lines.join('\n'));
	symlinkSync('production.js', path.join(root, 'src/node_modules/denied-kit/.env.js'));
	symlinkSync('.env.js', path.join(root, 'src/node_modules/denied-kit/link.js'));

	const build = spawnSync(process.execPath, [cliPath, 'build', '--runtime', 'node'], {
		cwd: root,
		env: { ...process.env, VITEST: '', NODE_ENV: 'production' },
		encoding: 'utf8',
		timeout: 90_000,
	});
	const output = `${build.stdout}${build.stderr}`;

	expect(build.error).toBeUndefined();
	expect(build.status).toBe(1);
	expect(output).toContain(
		'a page loads src/node_modules/denied-kit/link.js, which leads to src/node_modules/denied-kit/.env.js',
	);
	expect(output).not.toContain('the-secret');
	const client = path.join(root, 'dist/client');
	const written = existsSync(client) ? readdirSync(client, { recursive: true, encoding: 'utf8' }) : [];
	const scripts = written.filter((file) => file.endsWith('.js'));
	expect(scripts.filter((file) => readFileSync(path.join(client, file), 'utf8').includes('the-secret'))).toEqual([]);
});
