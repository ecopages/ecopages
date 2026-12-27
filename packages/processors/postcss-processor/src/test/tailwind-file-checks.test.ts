import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, test } from 'vitest';
import { PostCssProcessor } from '../postcss-processor';
import { tailwindV3Preset } from '../presets/tailwind-v3';
import { tailwindV4Preset } from '../presets/tailwind-v4';

const SECRET = 'the-secret-value';
let appRoot: string;

beforeEach(() => {
	appRoot = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'ecopages-tailwind-files-'))));
	write('package.json', '{"name":"app","imports":{"#env":"./.env.json","#app/*":"./*"}}');
	write('.env.json', `{"apiKey": ${SECRET}}`);
	write('.env', `API_KEY=${SECRET}\n`);
	write('src/secrets.ts', `export default {\n  apiKey: "${SECRET}",\n};\n`);
	write('src/partials/config.css', '@config "../../.env.json";\n.partial { color: red; }');
	write('src/partials/script.css', '@import "#app/src/secrets.ts";');
	write('src/tailwind.css', '@import "tailwindcss" source(none);');
	symlinkSync('../.env.json', path.join(appRoot, 'src/linked.json'));
	mkdirSync(path.join(appRoot, 'node_modules'));
	symlinkSync(
		path.dirname(createRequire(import.meta.resolve('@tailwindcss/postcss')).resolve('tailwindcss/package.json')),
		path.join(appRoot, 'node_modules/tailwindcss'),
		'junction',
	);
});

afterEach(() => rmSync(appRoot, { recursive: true, force: true }));

function write(file: string, content: string): void {
	mkdirSync(path.dirname(path.join(appRoot, file)), { recursive: true });
	writeFileSync(path.join(appRoot, file), content);
}

/** Runs the plugins of a preset over `css` as `src/main.css`, and returns the CSS or the error. */
async function run(preset: { plugins?: object }, css: string): Promise<string | Error> {
	return PostCssProcessor.processStringOrBuffer(css, {
		filePath: path.join(appRoot, 'src/main.css'),
		plugins: Object.values(preset.plugins ?? {}),
	}).catch((error: Error) => error);
}

describe('the Tailwind v4 preset', () => {
	const v4 = (css: string) => run(tailwindV4Preset({ referencePath: path.join(appRoot, 'src/tailwind.css') }), css);

	test.each([
		['a @config', '@config "../.env.json";', '.env.json'],
		['a @plugin', '@plugin "../.env.json";', '.env.json'],
		['a # import', '@plugin "#env";', '.env.json'],
		['a link', '@config "./linked.json";', '.env.json'],
		['an inlined partial', '@import "./partials/config.css";', '.env.json'],
		['a referenced stylesheet', '@reference "./partials/config.css";\n.a { color: red; }', '.env.json'],
		['a referenced file', '@reference "../.env";\n.a { color: red; }', '.env'],
		['a # import inside a rule', '@media print { @import "#app/src/secrets.ts"; }', 'src/secrets.ts'],
		['a partial inside a rule', '@media print { @import "./partials/script.css"; }', 'src/secrets.ts'],
	])('fails for %s before Tailwind reads the file', async (_name, css, refused) => {
		const error = await v4(css);

		expect(error).toBeInstanceOf(Error);
		expect((error as Error).message).toContain(`names ${path.join(appRoot, refused)}, which`);
		expect(String((error as Error).stack)).not.toContain(SECRET);
	});

	test.each([
		['in parentheses', '@config (../.env.json);'],
		['in parentheses, for a @plugin', '@plugin (../.env.json);'],
		['with text after the string', '@config "../.env.json" "";'],
		['in a referenced stylesheet', '@reference "./partials/unquoted.css";\n.a { color: red; }'],
	])('fails for a value that is not one quoted path, %s', async (_name, css) => {
		write('src/partials/unquoted.css', '@config (../../.env.json);');

		const error = await v4(css);

		expect(error).toBeInstanceOf(Error);
		expect((error as Error).message).toContain('must be one quoted path');
		expect(String((error as Error).stack)).not.toContain(SECRET);
	});

	test('still loads a plugin and a config', async () => {
		write('src/plugin.js', "module.exports = ({ addBase }) => addBase({ '.from-plugin': { color: 'red' } });");
		write('src/config.json', '{"theme":{"extend":{"colors":{"configured":"#123456"}}}}');

		const css = await v4(
			'@import "tailwindcss" source(none);\n@plugin "./plugin.js";\n@config "./config.json";\n.a { @apply text-configured; }',
		);

		expect(css).toContain('.from-plugin');
		expect(css).toContain('#123456');
	});
});

describe('the Tailwind v3 preset', () => {
	test.each([
		['a file', '@config "../.env.json";', '.env.json'],
		['a link', '@config "./linked.json";', '.env.json'],
		['an inlined partial', '@import "./partials/config.css";', '.env.json'],
	])('fails for the @config of %s before Tailwind loads it', async (_name, css, refused) => {
		const error = await run(tailwindV3Preset(), `${css}\n@tailwind utilities;`);

		expect(error).toBeInstanceOf(Error);
		expect((error as Error).message).toContain(`names ${path.join(appRoot, refused)}, which can hold secrets`);
		expect(String((error as Error).stack)).not.toContain(SECRET);
	});

	test('still loads a config', async () => {
		write('src/config.json', '{"content":[{"raw":"text-configured"}],"theme":{"colors":{"configured":"#123456"}}}');

		expect(await run(tailwindV3Preset(), '@config "./config.json";\n@tailwind utilities;')).toContain(
			'.text-configured',
		);
	});
});
