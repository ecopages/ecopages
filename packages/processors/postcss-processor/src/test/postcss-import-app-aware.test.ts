import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { Logger } from '@ecopages/logger';
import postcss from 'postcss';
import tailwindcss from '@tailwindcss/postcss';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { PostCssProcessor } from '../postcss-processor';
import { createAppAwarePostcssImport, resolveAppRootFromPath } from '../postcss-import-app-aware';

const tempDirs: string[] = [];

afterEach(() => {
	for (const dir of tempDirs.splice(0)) {
		rmSync(dir, { recursive: true, force: true });
	}
});

describe('resolveAppRootFromPath', () => {
	test('should resolve the postcss-processor package root from a nested css file', () => {
		const cssPath = path.resolve(__dirname, 'css/tailwind-reference.css');
		const appRoot = resolveAppRootFromPath(cssPath);

		expect(appRoot).toBe(path.resolve(__dirname, '../..'));
	});
});

describe('createAppAwarePostcssImport', () => {
	test('should resolve hoisted bare package imports through package exports', async () => {
		const tempRoot = path.fromNative(mkdtempSync(path.join(tmpdir(), 'ecopages-postcss-import-')));
		tempDirs.push(tempRoot);

		const appRoot = path.join(tempRoot, 'apps', 'synapse');
		const stylesDir = path.join(appRoot, 'src', 'styles');
		const packageDir = path.join(tempRoot, 'node_modules', '@tools', 'ai-tools-ui');

		mkdirSync(stylesDir, { recursive: true });
		mkdirSync(path.join(packageDir, 'styles'), { recursive: true });

		writeFileSync(path.join(appRoot, 'package.json'), JSON.stringify({ name: 'synapse-app', private: true }));
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({
				name: '@tools/ai-tools-ui',
				exports: {
					'./styles/theme': './styles/theme.css',
				},
			}),
		);
		writeFileSync(path.join(packageDir, 'styles', 'theme.css'), '.theme{color:red}');

		const result = await PostCssProcessor.processStringOrBuffer('@import "@tools/ai-tools-ui/styles/theme";', {
			filePath: path.join(stylesDir, 'reference.css'),
			plugins: [createAppAwarePostcssImport(appRoot)],
		});

		expect(result).toContain('.theme{color:red}');
	});

	test('rebases the relative urls of inlined files onto the importing stylesheet', async () => {
		const tempRoot = mkdtempSync(path.join(tmpdir(), 'ecopages-postcss-import-'));
		tempDirs.push(tempRoot);

		const appRoot = path.join(tempRoot, 'app');
		const stylesDir = path.join(appRoot, 'src', 'styles');
		const packageDir = path.join(appRoot, 'node_modules', '@fontsource', 'mono');
		mkdirSync(path.join(stylesDir, 'partials'), { recursive: true });
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(path.join(appRoot, 'package.json'), JSON.stringify({ name: 'app', private: true }));
		writeFileSync(
			path.join(packageDir, 'package.json'),
			JSON.stringify({ name: '@fontsource/mono', style: 'index.css' }),
		);
		writeFileSync(
			path.join(packageDir, 'index.css'),
			"@font-face{src:url(files/mono.woff2?v=1) format('woff2'),url('./files/mono.woff') format('woff'),url(data:font/woff2;base64,AA)}",
		);
		writeFileSync(
			path.join(stylesDir, 'partials', 'bg.css'),
			'.bg{background:url("../images/bg.png#x"),url(/root.png)}',
		);

		const result = await PostCssProcessor.processStringOrBuffer(
			"@import '@fontsource/mono';\n@import './partials/bg.css';\n.own{background:url(own.png)}",
			{ filePath: path.join(stylesDir, 'site.css'), plugins: [createAppAwarePostcssImport(appRoot)] },
		);

		expect(result).toContain(
			'src:url("../../node_modules/@fontsource/mono/files/mono.woff2?v=1") format(\'woff2\'),url("../../node_modules/@fontsource/mono/files/mono.woff") format(\'woff\'),url(data:font/woff2;base64,AA)',
		);
		expect(result).toContain('.bg{background:url("images/bg.png#x"),url(/root.png)}');
		expect(result).toContain('.own{background:url(own.png)}');
	});

	test('rebases an inlined package url wherever it points and leaves strings alone', async () => {
		const tempRoot = mkdtempSync(path.join(tmpdir(), 'ecopages-postcss-import-'));
		tempDirs.push(tempRoot);

		const appRoot = path.join(tempRoot, 'app');
		const stylesDir = path.join(appRoot, 'src', 'styles');
		const evilDir = path.join(appRoot, 'node_modules', 'evil');
		mkdirSync(path.join(evilDir, 'css'), { recursive: true });
		mkdirSync(stylesDir, { recursive: true });
		writeFileSync(path.join(appRoot, 'package.json'), JSON.stringify({ name: 'app', private: true }));
		writeFileSync(path.join(appRoot, '.env'), 'SECRET=1');
		writeFileSync(path.join(evilDir, 'package.json'), JSON.stringify({ name: 'evil', style: 'css/index.css' }));
		writeFileSync(path.join(evilDir, 'css', 'index.css'), '.e{background:url(../../../.env)}');
		writeFileSync(path.join(stylesDir, 'quoted.css'), '.q{content:"url(x.png)";background:url(a\\(1\\).png)}');

		const plugins = [createAppAwarePostcssImport(appRoot)];
		const evil = await PostCssProcessor.processStringOrBuffer("@import 'evil';", {
			filePath: path.join(stylesDir, 'site.css'),
			plugins,
		});
		const quoted = await PostCssProcessor.processStringOrBuffer("@import './styles/quoted.css';", {
			filePath: path.join(appRoot, 'src', 'site.css'),
			plugins,
		});

		expect(evil).toBe('.e{background:url("../../.env")}');
		expect(quoted).toBe('.q{content:"url(x.png)";background:url("styles/a(1).png")}');
	});

	test('orders a stylesheet imported twice at its last import, nested imports and dependencies included', async () => {
		const tempRoot = mkdtempSync(path.join(tmpdir(), 'ecopages-postcss-duplicate-'));
		tempDirs.push(tempRoot);
		const stylesDir = path.join(tempRoot, 'src', 'styles');
		mkdirSync(stylesDir, { recursive: true });
		writeFileSync(path.join(tempRoot, 'package.json'), JSON.stringify({ name: 'app', private: true }));
		writeFileSync(path.join(stylesDir, 'a.css'), '.x{color:red}');
		writeFileSync(path.join(stylesDir, 'b.css'), '.x{color:blue}');
		writeFileSync(path.join(stylesDir, 'c.css'), "@import './a.css';\n.c{color:green}");
		const main = path.join(stylesDir, 'main.css');

		const direct = await PostCssProcessor.processStringOrBuffer(
			"@import './a.css';\n@import './b.css';\n@import './a.css';",
			{ filePath: main, plugins: [createAppAwarePostcssImport(tempRoot)] },
		);
		const nested = await PostCssProcessor.processStringOrBuffer(
			"@import './a.css';\n@import './b.css';\n@import './c.css';",
			{ filePath: main, plugins: [createAppAwarePostcssImport(tempRoot)] },
		);

		expect(direct).toBe('.x{color:blue}\n.x{color:red}');
		expect(nested).toBe('.x{color:blue}\n.x{color:red}\n.c{color:green}');
	});

	test('keeps the only reachable import of a stylesheet that an import cycle closes on', async () => {
		const tempRoot = mkdtempSync(path.join(tmpdir(), 'ecopages-postcss-cycle-'));
		tempDirs.push(tempRoot);
		const stylesDir = path.join(tempRoot, 'src', 'styles');
		mkdirSync(stylesDir, { recursive: true });
		writeFileSync(path.join(tempRoot, 'package.json'), JSON.stringify({ name: 'app', private: true }));
		writeFileSync(path.join(stylesDir, 'a.css'), "@import './b.css';\n.a{color:red}");
		writeFileSync(path.join(stylesDir, 'b.css'), "@import './a.css';\n.b{color:blue}");

		const css = await PostCssProcessor.processStringOrBuffer("@import './a.css';", {
			filePath: path.join(stylesDir, 'main.css'),
			plugins: [createAppAwarePostcssImport(tempRoot)],
		});

		expect(css.trim()).toBe('.b{color:blue}\n.a{color:red}');
	});
});

describe('a stylesheet imported more than once', () => {
	/** Inlines `main.css` of an app that holds `files`, with one line for each statement that is left. */
	async function inline(files: Record<string, string>): Promise<string[]> {
		const root = mkdtempSync(path.join(tmpdir(), 'ecopages-postcss-repeated-'));
		tempDirs.push(root);
		writeFileSync(path.join(root, 'package.json'), '{}');
		for (const [name, css] of Object.entries(files)) writeFileSync(path.join(root, name), css);
		const css = await PostCssProcessor.processStringOrBuffer(files['main.css']!, {
			filePath: path.join(root, 'main.css'),
			plugins: [createAppAwarePostcssImport(root)],
		});
		return postcss.parse(css).nodes.map((node) => node.toString().replace(/\s+/g, ''));
	}

	test('keeps what it imports itself when two others import it', async () => {
		expect(
			await inline({
				'main.css': "@import './a.css';\n@import './b.css';",
				'a.css': "@import './base.css';\n.a{color:red}",
				'b.css': "@import './base.css';\n.b{color:red}",
				'base.css': "@import './tokens.css';\n.base{color:red}",
				'tokens.css': ':root{--c:red}',
			}),
		).toEqual(['.a{color:red}', ':root{--c:red}', '.base{color:red}', '.b{color:red}']);
	});

	test('keeps it once for each condition', async () => {
		const files = { 't.css': '.t{color:red}' };
		expect(
			await inline({ ...files, 'main.css': "@import './t.css' screen;\n@import url('./t.css') print;" }),
		).toEqual(['@mediascreen{.t{color:red}}', '@mediaprint{.t{color:red}}']);
		expect(await inline({ ...files, 'main.css': "@import './t.css';\n@import './t.css' (width > 40em);" })).toEqual(
			['.t{color:red}', '@media(width>40em){.t{color:red}}'],
		);
		expect(await inline({ ...files, 'main.css': "@import './t.css' print;\n@import './t.css'  print;" })).toEqual([
			'@mediaprint{.t{color:red}}',
		]);
	});

	test('counts the conditions of the imports that lead to it', async () => {
		expect(
			await inline({
				'main.css': "@import './a.css' screen;\n@import './b.css' print;",
				'a.css': "@import './t.css';",
				'b.css': "@import './t.css';",
				't.css': '.t{color:red}',
			}),
		).toEqual(['@mediascreen{.t{color:red}}', '@mediaprint{.t{color:red}}']);
	});

	test('keeps the order in which layers are first named', async () => {
		const css = await inline({
			'main.css':
				"@import './t.css' layer(base);\n@import './u.css' layer(utilities);\n@import './t.css' layer(base);",
			't.css': '.t{color:red}',
			'u.css': '.u{color:red}',
		});
		expect(css).toEqual(['@layerbase', '@layerutilities{.u{color:red}}', '@layerbase{.t{color:red}}']);
	});

	test('reads a deep chain of shared imports in little time', async () => {
		const files: Record<string, string> = {
			'main.css': "@import './a0.css';\n@import './b0.css';",
			'end.css': '.end{color:red}',
		};
		for (let level = 0; level < 30; level += 1) {
			const next =
				level === 29
					? "@import './end.css';"
					: `@import './a${level + 1}.css';\n@import './b${level + 1}.css';`;
			files[`a${level}.css`] = files[`b${level}.css`] = next;
		}
		expect(await inline(files)).toEqual(['.end{color:red}']);
	});
});

describe('an @import of a file that is not a stylesheet', () => {
	const SECRET = 'the-secret-value';
	let appRoot: string;

	beforeEach(() => {
		appRoot = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'ecopages-postcss-refused-'))));
		tempDirs.push(appRoot);
		mkdirSync(path.join(appRoot, 'src/partials'), { recursive: true });
		write('package.json', JSON.stringify({ name: 'app', private: true }));
		write('.yarnrc.yml', `npmAuthToken: "${SECRET}"\n`);
		write('src/.env.css', `.${SECRET}{color:red}`);
		write('src/base.css', '.base{color:red}');
		write('src/partials/leaky.css', '@import "../../.yarnrc.yml";\n.leaky{color:red}');
	});

	afterEach(() => vi.restoreAllMocks());

	function write(file: string, content: string): void {
		writeFileSync(path.join(appRoot, file), content);
	}

	/** Processes `css` as `src/main.css` with the import step and Tailwind, which inlines the `@import`s it finds. */
	async function run(css: string) {
		return await postcss([
			createAppAwarePostcssImport(appRoot),
			tailwindcss({ base: appRoot, optimize: false }) as unknown as postcss.AcceptedPlugin,
		]).process(css, { from: path.join(appRoot, 'src/main.css') });
	}

	test.each([
		['a file of another type', '../.yarnrc.yml', '.yarnrc.yml'],
		['a dotfile', './.env.css', 'src/.env.css'],
		['a link to one', './theme.css', '.yarnrc.yml'],
	])('is left external with a warning for %s', async (_name, specifier, real) => {
		symlinkSync('../.yarnrc.yml', path.join(appRoot, 'src/theme.css'));

		const result = await run(
			`@charset "utf-8";\n@import "./base.css";\n@import "${specifier}" screen;\n.a{color:red}`,
		);

		expect(result.css).not.toContain(SECRET);
		expect(result.css).toContain(`@import url("${specifier}") screen;`);
		expect(result.css.indexOf('@import')).toBeLessThan(result.css.indexOf('.base'));
		expect(result.css.indexOf('@charset')).toBeLessThan(result.css.indexOf('@import'));
		expect(result.css).toContain('.base');
		expect(result.warnings().map(({ text }) => text)).toEqual([
			`@import ${JSON.stringify(specifier)} in ${path.join(appRoot, 'src/main.css')} names ${path.join(appRoot, real)}, which is not a stylesheet, so it is not inlined.`,
		]);
		expect(
			result.messages.filter(({ type, file }) => type === 'dependency' && String(file).endsWith('.yml')),
		).toEqual([]);
	});

	test.each([
		['a partial', '@import "./partials/leaky.css";\n.a{color:red}'],
		['a partial imported after a rule', '.a{color:red}\n@import "./partials/leaky.css";'],
		['a partial imported inside a rule', '@media print{@import "./partials/leaky.css";}'],
		['a rule', '@media print{@import "../.yarnrc.yml";}'],
	])('is not inlined when it stands in %s', async (_name, css) => {
		const result = await run(css);

		expect(result.css).not.toContain(SECRET);
		expect(result.warnings().map(({ text }) => text)).toContainEqual(
			expect.stringContaining(`names ${path.join(appRoot, '.yarnrc.yml')}, which is not a stylesheet`),
		);
	});

	test.each(['pcss', 'postcss'])('inlines a .%s partial', async (extension) => {
		write(`src/base.${extension}`, '.other{color:red}');

		const result = await run(`@import "./base.${extension}";\n.a{color:red}`);

		expect(result.css).toContain('.other');
		expect(result.warnings()).toEqual([]);
	});

	test('fails without reading the file for CSS that has no file name', async () => {
		vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined as never);

		const processed = PostCssProcessor.processStringOrBuffer('@import "./.yarnrc.yml";', {
			plugins: [createAppAwarePostcssImport(appRoot)],
		});

		await expect(processed).rejects.toThrow('.yarnrc.yml, which is not a stylesheet.');
	});

	test('names the file of a partial in a linked folder from the stylesheet it moves to', async () => {
		vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined as never);
		mkdirSync(path.join(appRoot, 'shared/css'), { recursive: true });
		write('shared/css/data.txt', 'data');
		write('shared/above.txt', 'data');
		write('shared/css/a.css', "@import './data.txt';\n@import '../above.txt';\n.a{color:red}");
		symlinkSync('../shared/css', path.join(appRoot, 'src/vendor'));

		const result = await run("@import './vendor/a.css';");

		expect(result.css).toContain('../shared/css/data.txt');
		expect(result.css).toContain('../shared/above.txt');
	});

	test('names the file of a linked partial, whose paths start at the folder that holds the link', async () => {
		vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined as never);
		mkdirSync(path.join(appRoot, 'shared/css'), { recursive: true });
		mkdirSync(path.join(appRoot, 'src/parts'));
		write('src/parts/data.txt', 'data');
		write('shared/css/a.css', "@import './data.txt';\n.a{color:red}");
		symlinkSync('../../shared/css/a.css', path.join(appRoot, 'src/parts/link.css'));

		const result = await run("@import './parts/link.css';");

		expect(result.css).toMatch(/@import url\(["']?parts\/data\.txt["']?\)/);
	});

	test('names the file of a partial from the stylesheet it moves to', async () => {
		vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined as never);
		for (const folder of ['one', 'two']) {
			mkdirSync(path.join(appRoot, 'src', folder));
			write(`src/${folder}/data.txt`, folder);
			write(`src/${folder}/a.css`, `@import './data.txt' screen;\n.${folder}{color:red}`);
		}

		const result = await run('@import "./one/a.css";\n@import "./two/a.css";');

		expect(
			[...result.css.matchAll(/@import url\(["']?([^"')]+)["']?\) screen;/g)].map((match) => match[1]),
		).toEqual(['one/data.txt', 'two/data.txt']);
	});

	test('keeps one @import of a file that two partials name by different paths', async () => {
		mkdirSync(path.join(appRoot, 'src/one'));
		write('src/data.txt', 'data');
		write('src/one/a.css', "@import '../data.txt';");
		write('src/b.css', "@import './data.txt';");

		const result = await run('@import "./one/a.css";\n@import "./b.css";');

		expect(result.css.match(/@import url\([^)]*\)/g)).toHaveLength(1);
		expect(result.css).toContain('data.txt');
		expect(result.css).not.toContain('../');
	});
});
