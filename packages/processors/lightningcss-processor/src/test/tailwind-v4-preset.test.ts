import fs from 'node:fs';
import { afterEach, describe, expect, test } from 'vitest';
import { path } from '@ecopages/file-system/path';
import { TAILWIND_FLAGS } from '../presets/tailwind-v4.ts';
import { createTailwindApp, removeTailwindApps } from './tailwind-app.ts';

afterEach(removeTailwindApps);

describe('tailwindV4Preset', () => {
	test('repeats the Tailwind flags it reads as the installed Tailwind defines them', async () => {
		const { Features, Polyfills } = (await import('@tailwindcss/node')) as unknown as Record<
			string,
			Record<string, number>
		>;

		expect(TAILWIND_FLAGS).toEqual({
			featuresNone: Features.None,
			featuresUtilities: Features.Utilities,
			polyfillsAll: Polyfills.All,
			polyfillsAtProperty: Polyfills.AtProperty,
		});
	});

	test('generates the utilities the app uses, without PostCSS', async () => {
		const { processor, write, referencePath } = await createTailwindApp();
		write('src/pages/index.tsx', '<div className="bg-rose-600 text-brand" />');

		const { css } = await processor.transformStylesheet(
			'@import "tailwindcss";\n@theme { --color-brand: #ff0000; }\n',
			referencePath,
		);

		expect(css).toMatch(/\.bg-rose-600\s*\{/u);
		expect(css).toMatch(/\.text-brand\s*\{/u);
		expect(css).not.toMatch(/\.text-amber-500\s*\{/u);
	});

	test('runs the Lightning CSS steps over the generated CSS', async () => {
		const { processor, write, referencePath } = await createTailwindApp({ minify: true, targets: ['chrome 90'] });
		write('src/pages/index.tsx', '<div className="p-4" />');

		const { css } = await processor.transformStylesheet(
			'@import "tailwindcss";\n.card { & .title { margin: 0; } }',
			referencePath,
		);

		expect(css.replace(/^\/\*!.*?\*\/\n/u, '')).not.toContain('\n');
		expect(css).toContain('.card .title{margin:0}');
		expect(css).toMatch(/\.p-4\{/u);
	});

	test('fails on Sass-style suffix nesting, whether Tailwind compiles the stylesheet or not', async () => {
		const { processor, write, referencePath } = await createTailwindApp({ targets: ['chrome 90'] });
		write('src/pages/index.tsx', '<div className="p-4" />');

		await expect(
			processor.transformStylesheet('@import "tailwindcss";\n.card { &--wide { margin: 0; } }', referencePath),
		).rejects.toThrow(/--wide/u);
		const plain = write('src/pages/plain.css', '.card { &--wide { margin: 0; } }');
		await expect(processor.transformStylesheet('.card { &--wide { margin: 0; } }', plain)).rejects.toThrow(
			/&--wide.*Sass-style suffix nesting/su,
		);
	});

	test('applies the utilities of @apply through an @reference to the entry, emitting nothing of the entry', async () => {
		const { processor, write } = await createTailwindApp();
		write('src/pages/index.tsx', '<div className="bg-rose-600" />');
		const file = write('src/pages/index.css', '.btn { @apply bg-brand p-4; }');

		const { css, dependencies } = await processor.transformStylesheet('.btn { @apply bg-brand p-4; }', file);

		expect(css).toContain('.btn');
		expect(css).toMatch(/background-color:\s*var\(--color-brand/u);
		expect(css).toMatch(/padding:/u);
		expect(css).not.toContain('.bg-rose-600');
		expect(css).not.toContain('@layer');
		expect(dependencies).toContain(path.join(path.dirname(path.dirname(file)), 'styles/tailwind.css'));
	});

	test('keeps the imports of a stylesheet that uses @apply', async () => {
		const { processor, write } = await createTailwindApp();
		write('src/pages/part.css', '.part { color: blue; }');
		const source = '@import "./part.css";\n.btn { @apply p-4; }';
		const file = write('src/pages/index.css', source);

		const { css, dependencies } = await processor.transformStylesheet(source, file);

		expect(css).toContain('.part');
		expect(css).toContain('.btn');
		expect(dependencies).toContain(path.join(path.dirname(file), 'part.css'));
	});

	test('scopes a CSS Module that uses @apply and applies the utilities to the scoped class', async () => {
		const { processor, write } = await createTailwindApp();
		const source = '.card { @apply bg-brand p-4; }\n.title { @apply text-brand; }';
		const file = write('src/components/card.module.css', source);

		const { css, exports } = await processor.transformStylesheet(source, file);

		expect(Object.keys(exports ?? {})).toEqual(['card', 'title']);
		const scoped = exports!.card!.split(' ')[0]!;
		expect(css).toMatch(new RegExp(`\\.${scoped}\\s*\\{[^}]*padding:`, 'u'));
		expect(css).not.toContain('@property');
		expect(css).not.toContain('.bg-brand');
	});

	test('leaves a stylesheet with no Tailwind syntax as the plain Processor would write it', async () => {
		const { processor, write } = await createTailwindApp({ minify: true });
		const file = write('src/pages/plain.css', '.a {\n  color: red;\n}\n');

		const { css } = await processor.transformStylesheet('.a {\n  color: red;\n}\n', file);

		expect(css).toBe('.a{color:red}');
	});

	test('resolves a tsconfig alias imported from a Tailwind stylesheet', async () => {
		const { processor, write } = await createTailwindApp();
		write(
			'tsconfig.json',
			JSON.stringify({ compilerOptions: { baseUrl: '.', paths: { '@styles/*': ['src/styles/*'] } } }),
		);
		write('src/styles/tokens.css', '.token { color: green; }');
		const source = '@import "@styles/tokens.css";\n.a { @apply p-4; }';
		const file = write('src/pages/index.css', source);

		const { css } = await processor.transformStylesheet(source, file);

		expect(css).toContain('.token');
	});

	test('fails a stylesheet that applies a utility that does not exist, naming the file', async () => {
		const { processor, write } = await createTailwindApp();
		const source = '.a { @apply not-a-utility; }';
		const file = write('src/pages/broken.css', source);

		await expect(processor.transformStylesheet(source, file)).rejects.toThrow(/broken\.css.*not-a-utility/su);
	});

	test('keeps the message of a Tailwind syntax error without a made-up position', async () => {
		const { processor, write } = await createTailwindApp();
		const source = '@import "tailwindcss";\n.a { content: "unterminated; }';
		const file = write('src/pages/syntax.css', source);

		const error = await processor.transformStylesheet(source, file).catch((caught: Error) => caught);

		expect(error).toBeInstanceOf(Error);
		expect((error as Error).message).toContain('syntax.css');
		expect((error as Error).message).not.toContain('undefined');
	});
});

describe('an @import of a file that is not a stylesheet, with Tailwind', () => {
	const SECRET = 'the-secret-value';

	async function createAppWithSecrets(options = {}) {
		const app = await createTailwindApp(options);
		app.write('.yarnrc.yml', `npmAuthToken: "${SECRET}"\n`);
		app.write('settings.json', `{"token":"${SECRET}"}`);
		app.write('src/.env.css', `.${SECRET} { color: red; }`);
		app.write('src/partials/leaky.css', '@import "../../.yarnrc.yml";');
		app.write('node_modules/acme/package.json', '{"name":"acme","exports":{"./env":{"style":"./.env.css"}}}');
		app.write('node_modules/acme/.env.css', `.${SECRET} { color: red; }`);
		fs.symlinkSync('../.yarnrc.yml', path.join(app.rootDir, 'src/theme.css'));
		app.write('package.json', '{"name":"app","imports":{"#env":"./.env.json","#app/*":"./*"}}');
		app.write('.env.js', `export default {\n  apiKey: "${SECRET}",\n};\n`);
		app.write('.env.json', `{"apiKey": ${SECRET}}`);
		app.write('src/secrets.ts', `export default {\n  apiKey: "${SECRET}",\n};\n`);
		app.write('src/partials/module.css', '@import "#app/src/secrets.ts";');
		app.write('src/themed/package.json', '{"style":"./theme.json"}');
		app.write('src/themed/theme.json', `{"token":"${SECRET}"}`);
		app.write('node_modules/kit/package.json', '{"name":"kit","style":"./theme.json"}');
		app.write('node_modules/kit/theme.json', `{"token":"${SECRET}"}`);
		app.write('node_modules/kit/config.js', `export default {\n  apiKey: "${SECRET}",\n};\n`);
		return app;
	}

	test.each([
		['a file of another type', '@import "../.yarnrc.yml";', '.yarnrc.yml'],
		['a JSON file', '@import "../settings.json";', 'settings.json'],
		['a dotfile', '@import "./.env.css";', 'src/.env.css'],
		['a link', '@import "./theme.css";', '.yarnrc.yml'],
		['a partial that imports one', '@import "./partials/leaky.css";', '.yarnrc.yml'],
		['a rule after another', '.a { color: red; }\n@import "../.yarnrc.yml";', '.yarnrc.yml'],
		['a package', '@import "acme/env";', 'node_modules/acme/.env.css'],
		['a script a # import names', '@import "#app/src/secrets.ts";', 'src/secrets.ts'],
		['a dotfile a # import names', '@import "#app/.env.js";', '.env.js'],
		['a script of a package', '@import "kit/config.js";', 'node_modules/kit/config.js'],
		['a package whose style is a JSON file', '@import "kit";', 'node_modules/kit/theme.json'],
		['a folder whose style is a JSON file', '@import "./themed";', 'src/themed/theme.json'],
		['a partial that imports a script', '@import "./partials/module.css";', 'src/secrets.ts'],
		['an @reference', '@reference "#app/src/secrets.ts";', 'src/secrets.ts'],
	])('fails for %s without quoting it', async (_name, css, refused) => {
		const { processor, write, rootDir } = await createAppWithSecrets();
		const main = write('src/main.css', css);

		const error = await processor.transformStylesheet(css, main).then(
			() => undefined,
			(reason: Error) => reason,
		);

		expect(error?.message).toContain(`names ${path.join(rootDir, refused)}, which is not a stylesheet.`);
		expect(error?.message).not.toContain(SECRET);
	});

	test.each([
		['@config "../.env.json";', '.env.json'],
		['@plugin "../.env.json";', '.env.json'],
		['@plugin "#env";', '.env.json'],
		['@plugin "./linked.json";', '.env.json'],
	])('fails before it loads the denied file of %s', async (statement, refused) => {
		const { processor, write, rootDir } = await createAppWithSecrets();
		fs.symlinkSync('../.env.json', path.join(rootDir, 'src/linked.json'));
		const css = `${statement}\n.a { @apply p-4; }`;

		const error = await processor.transformStylesheet(css, write('src/main.css', css)).then(
			() => undefined,
			(reason: Error) => reason,
		);

		expect(error?.message).toContain(`names ${path.join(rootDir, refused)}, which can hold secrets`);
		expect(error?.message).not.toContain(SECRET);
	});

	test('still loads a plugin, a config and the stylesheet of a package', async () => {
		const { processor, write } = await createAppWithSecrets();
		write(
			'src/plugin.js',
			"export default ({ addUtilities }) => addUtilities({ '.from-plugin': { color: 'red' } });",
		);
		write('src/config.json', '{"theme":{"extend":{"colors":{"configured":"#123456"}}}}');
		write('node_modules/buttons/package.json', '{"name":"buttons","style":"./main.css"}');
		write('node_modules/buttons/main.css', '.from-package { color: red; }');
		write('src/imported.css', '.from-import { color: red; }');
		write('src/pages/index.tsx', '<div className="from-plugin text-configured" />');
		const css = [
			'@import "tailwindcss";',
			'@import "buttons";',
			'@import "#app/src/imported.css";',
			'@plugin "./plugin.js";',
			'@config "./config.json";',
		].join('\n');

		const result = await processor.transformStylesheet(css, write('src/main.css', css));

		expect(result.css).toContain('.from-plugin');
		expect(result.css).toContain('.text-configured');
		expect(result.css).toContain('.from-package');
		expect(result.css).toContain('.from-import');
	});

	test.each(['pcss', 'postcss'])('inlines a .%s partial, with Tailwind and without', async (extension) => {
		const { processor, write } = await createAppWithSecrets();
		const partial = write(`src/partials/base.${extension}`, '.base { color: red; }');

		for (const extra of ['', '\n.a { @apply p-4; }']) {
			const css = `@import "./partials/base.${extension}";${extra}`;
			const result = await processor.transformStylesheet(css, write('src/main.css', css));

			expect(result.css).toContain('.base');
			expect(result.dependencies).toContain(partial);
		}
	});

	test('compiles the Tailwind entry when a plugin rewrites every stylesheet', async () => {
		const { processor, write } = await createAppWithSecrets({
			plugins: [{ name: 'comment', transformSource: (css: string) => `${css}\n/* seen */` }],
		});
		write('src/pages/index.tsx', '<div className="p-4" />');
		const css = '@import "tailwindcss";';

		const result = await processor.transformStylesheet(css, write('src/main.css', css));

		expect(result.css).toContain('.p-4');
	});

	test('fails for a partial a plugin rewrites', async () => {
		const { processor, write } = await createAppWithSecrets({
			plugins: [{ name: 'comment', transformSource: (css: string) => `${css}\n/* seen */` }],
		});
		const css = '@import "./partials/leaky.css";';

		await expect(processor.transformStylesheet(css, write('src/main.css', css))).rejects.toThrow(
			'which is not a stylesheet.',
		);
	});
});
