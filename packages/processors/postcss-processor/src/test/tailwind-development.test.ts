import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import { finalizeEcoPagesConfig } from '@ecopages/core/config';
import { createRecordingBridge, DevelopmentStylesheetService } from '@ecopages/core/processor/contract';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, test } from 'vitest';
import { PostCssProcessorPlugin } from '../plugin.ts';
import { tailwindV4Preset } from '../presets/tailwind-v4.ts';

const roots: string[] = [];

afterEach(() => {
	for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

/**
 * A running development stylesheet service on an app whose Tailwind entry imports the `theme.css` beside it.
 *
 * @remarks
 * This package has Tailwind v3 installed, so the app's `node_modules` links the v4 package the preset uses.
 */
async function startDevelopment(files: Record<string, string>, entryPath = 'src/styles/tailwind.css') {
	const rootDir = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'postcss-tailwind-'))));
	roots.push(rootDir);
	const write = (relativePath: string, contents: string) => {
		const file = path.join(rootDir, relativePath);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, contents);
		return file;
	};
	fs.mkdirSync(path.join(rootDir, 'node_modules'), { recursive: true });
	fs.symlinkSync(
		path.dirname(createRequire(import.meta.resolve('@tailwindcss/postcss')).resolve('tailwindcss/package.json')),
		path.join(rootDir, 'node_modules/tailwindcss'),
		'junction',
	);
	write('package.json', JSON.stringify({ name: 'tailwind-app', private: true }));
	const entry = write(entryPath, '@import "tailwindcss" source(none);\n@import "./theme.css";\n');
	for (const [file, contents] of Object.entries(files)) write(file, contents);

	const processor = new PostCssProcessorPlugin({ options: tailwindV4Preset({ referencePath: entry }) });
	const config = await finalizeEcoPagesConfig({ rootDir, srcDir: 'src', distDir: 'dist', processors: [processor] });
	processor.setContext(config);
	const stylesheets = new DevelopmentStylesheetService(config);
	await stylesheets.prewarm();
	return {
		stylesheets,
		reads: (relativePath: string) =>
			config.appRuntime?.build?.buildInputIndex.hasWatchPath(path.join(rootDir, relativePath)),
		edit: async (relativePath: string, contents: string) => {
			const { bridge, refreshed, errors } = createRecordingBridge();
			await stylesheets.applyChanges(
				{ created: [], changed: [write(relativePath, contents)], deleted: [] },
				bridge,
			);
			return { refreshed: refreshed.map((file) => path.relative(rootDir, file)).sort(), errors };
		},
		outputOf: (relativePath: string) =>
			fs.readFileSync(
				path.join(config.absolutePaths.distDir, 'assets', path.relative('src', relativePath)),
				'utf8',
			),
	};
}

describe('Tailwind v4 stylesheets that use @apply, in development', () => {
	test('follow an edit to a partial of the Tailwind entry, and so does the entry', async () => {
		const app = await startDevelopment({
			'src/styles/theme.css':
				'@theme inline { --color-brand: #ff0000; }\n@utility boxed { padding: 1px; }\n.themed { margin: 1px; }\n',
			'src/pages/card.css': '.card { @apply text-brand boxed; }\n',
			'src/pages/plain.css': '.plain { color: red; }\n',
		});
		expect(app.outputOf('src/pages/card.css')).toContain('padding:1px');

		const { refreshed } = await app.edit(
			'src/styles/theme.css',
			'@theme inline { --color-brand: #00ff00; }\n@utility boxed { padding: 2px; }\n.themed { margin: 2px; }\n',
		);

		expect(refreshed).toEqual(expect.arrayContaining(['src/pages/card.css', 'src/styles/tailwind.css']));
		expect(refreshed).not.toContain('src/pages/plain.css');
		expect(app.outputOf('src/pages/card.css')).toContain('padding:2px');
		expect(app.outputOf('src/pages/card.css')).toMatch(/color:(?:#0f0|lime)/u);
		expect(app.outputOf('src/styles/tailwind.css')).toContain('margin:2px');
	});

	test('follow an edit to the Tailwind entry itself, whose error shows', async () => {
		const app = await startDevelopment({
			'src/styles/theme.css': '@utility boxed { padding: 1px; }\n',
			'src/pages/card.css': '.card { @apply boxed; }\n',
		});
		const entry = (rule: string) =>
			`@import "tailwindcss" source(none);\n@utility boxed { padding: 3px; }\n${rule}`;
		await app.edit('src/styles/tailwind.css', entry(''));
		expect(app.outputOf('src/pages/card.css')).toContain('padding:3px');

		const { errors } = await app.edit('src/styles/tailwind.css', entry('.x { @apply not-a-utility; }\n'));

		expect(errors).toHaveLength(1);
		expect(errors[0]).toContain('not-a-utility');
	});

	test('do not hide an error of the Tailwind entry while they build', async () => {
		const files = { 'src/styles/theme.css': '', 'src/pages/card.css': '.card { @apply p-4; }\n' };
		const app = await startDevelopment(files);
		const entry = '@import "tailwindcss" source(none);\n';

		const { errors } = await app.edit('src/styles/tailwind.css', `${entry}.a[ { color: red }\n`);

		expect(errors).toHaveLength(1);
		expect(app.stylesheets.failureMessages()).toEqual(errors);
		await app.edit('src/styles/tailwind.css', entry);
		expect(app.stylesheets.failureMessages()).toEqual([]);
	});

	test('show an error of the Tailwind entry once, however many fail with it', async () => {
		const app = await startDevelopment({
			'src/styles/theme.css': '',
			'src/pages/card.css': '.card { @apply p-4; }\n',
			'src/pages/list.css': '.list { @apply p-4; }\n',
		});

		const { errors } = await app.edit('src/styles/theme.css', '.x { color: red;\n');

		expect(errors).toHaveLength(1);
		expect(app.stylesheets.failureMessages()).toEqual(errors);
	});

	test('count a Tailwind entry outside srcDir, and what it imports, as read by the app', async () => {
		const app = await startDevelopment(
			{
				'theme/theme.css': '@utility boxed { padding: 1px; }\n',
				'theme/unused.css': '',
				'src/pages/card.css': '.card { @apply boxed; }\n',
			},
			'theme/tailwind.css',
		);

		expect(app.reads('theme/tailwind.css')).toBe(true);
		expect(app.reads('theme/theme.css')).toBe(true);
		expect(app.reads('theme/unused.css')).toBe(false);
	});
});
