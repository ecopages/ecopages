import fs from 'node:fs';
import os from 'node:os';
import { finalizeEcoPagesConfig } from '@ecopages/core/config';
import { createRecordingBridge, DevelopmentStylesheetService } from '@ecopages/core/processor/contract';
import { path } from '@ecopages/file-system/path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { PostCssProcessorPlugin } from '../plugin.ts';

const roots: string[] = [];

afterEach(() => {
	for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

/** A plugin package that appends a rule named after its options: a string, or an object with a `name`. */
const MARKER_PLUGIN = `module.exports = (options = {}) => ({
	postcssPlugin: 'marker',
	OnceExit: (root) => void root.append('.' + (typeof options === 'string' ? options : (options.name ?? 'unnamed')) + ' { top: 0 }'),
});
module.exports.postcss = true;`;

const colorConfig = (color: string) =>
	`{ plugins: [{ postcssPlugin: 'color', Declaration(decl) { if (decl.value !== '${color}') decl.value = '${color}'; } }] }`;

async function createApp(configName: string, config: string) {
	const rootDir = path.fromNative(fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'postcss-config-'))));
	roots.push(rootDir);
	const write = (relativePath: string, contents: string) => {
		const file = path.join(rootDir, relativePath);
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(file, contents);
		return file;
	};
	write('package.json', JSON.stringify({ name: 'postcss-app', private: true }));
	write('node_modules/marker/package.json', JSON.stringify({ name: 'marker', main: 'index.cjs' }));
	write('node_modules/marker/index.cjs', MARKER_PLUGIN);
	write(configName, config);
	const stylesheet = write('src/page.css', '.page { color: red }');
	const processor = new PostCssProcessorPlugin();
	const appConfig = await finalizeEcoPagesConfig({
		rootDir,
		srcDir: 'src',
		distDir: 'dist',
		processors: [processor],
	});
	processor.setContext(appConfig);
	return {
		appConfig,
		processor,
		write,
		transform: async () => (await processor.transformStylesheet('.page { color: red }', stylesheet)).css,
	};
}

describe('PostCSS config file', () => {
	test.each([
		['a syntax error', 'export default {', 'postcss.config.mjs'],
		['a missing import', "import 'not-installed';\nexport default { plugins: [] };", 'not-installed'],
		['a plugin that is not installed', "export default { plugins: { 'not-installed': {} } };", '"not-installed"'],
		['no plugins', 'export default { map: false };', 'must export `plugins`'],
		['a function that returns nothing', 'export default () => {};', 'must export an object'],
	])('fails the stylesheet on %s', async (_name, config, message) => {
		const app = await createApp('postcss.config.mjs', config);

		await expect(app.transform()).rejects.toThrow(message);
	});

	test('accepts plugins given by name with their options, and leaves out one set to false', async () => {
		const app = await createApp(
			'postcss.config.cjs',
			"module.exports = { plugins: { marker: { name: 'named' } } };",
		);
		expect(await app.transform()).toContain('.named');

		const withText = await createApp('postcss.config.mjs', "export default { plugins: { marker: 'text' } };");
		expect(await withText.transform()).toContain('.text');

		for (const none of ['{}', 'true', 'null', 'undefined']) {
			const withoutOptions = await createApp(
				'postcss.config.mjs',
				`export default { plugins: { marker: ${none} } };`,
			);
			expect(await withoutOptions.transform()).toContain('.unnamed');
		}

		const disabled = await createApp(
			'postcss.config.mjs',
			"export default { plugins: { marker: false, 'not-installed': false } };",
		);
		expect(await disabled.transform()).toBe('.page { color: red }');
	});

	test('calls a config that is a function with the environment and the app root', async () => {
		const app = await createApp(
			'postcss.config.mjs',
			"export default async ({ env, cwd }) => ({ plugins: { marker: { name: env + (cwd === import.meta.dirname ? '-root' : '') } } });",
		);

		expect(await app.transform()).toContain('.production-root');
	});

	test('keeps the plugins of the latest save when an earlier load of the config ends after it', async () => {
		const started = Promise.withResolvers<void>();
		const gate = Promise.withResolvers<void>();
		vi.stubGlobal('postcssConfigLoad', { started: started.resolve, gate: gate.promise });
		const app = await createApp(
			'postcss.config.mjs',
			`postcssConfigLoad.started();\nawait postcssConfigLoad.gate;\nexport default ${colorConfig('green')};`,
		);
		const early = app.transform();
		await started.promise;

		app.processor.invalidateStylesheets([
			app.write('postcss.config.mjs', `export default ${colorConfig('blue')};`),
		]);
		expect(await app.transform()).toContain('color: blue');
		gate.resolve();

		expect(await early).toContain('color: blue');
		expect(await app.transform()).toContain('color: blue');
	});

	test.each([
		['postcss.config.mjs', 'export default'],
		['postcss.config.cjs', 'module.exports ='],
	])('is loaded again after an edit to %s in development, and recovers from a failure', async (name, prefix) => {
		const app = await createApp(name, `${prefix} {`);
		expect(app.processor.getWatchConfig()?.paths).toContain(path.join(app.appConfig.rootDir, name));
		const stylesheets = new DevelopmentStylesheetService(app.appConfig);
		await stylesheets.prewarm();
		expect(stylesheets.failureMessages()).toEqual([expect.stringContaining(name)]);
		const save = async (config: string) => {
			const { bridge, refreshed } = createRecordingBridge();
			const changed = [app.write(name, `${prefix} ${config}`)];
			await stylesheets.applyChanges({ created: [], changed, deleted: [] }, bridge);
			return refreshed.map((file) => path.basename(file));
		};
		const output = () => fs.readFileSync(path.join(app.appConfig.absolutePaths.distDir, 'assets/page.css'), 'utf8');

		expect(await save(colorConfig('green'))).toEqual(['page.css']);
		expect(stylesheets.failureMessages()).toEqual([]);
		expect(output()).toContain('color: green');

		expect(await save(colorConfig('blue'))).toEqual(['page.css']);
		expect(output()).toContain('color: blue');
	});
});
