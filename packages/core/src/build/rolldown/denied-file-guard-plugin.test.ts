import { mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { assertBuildSucceeded } from '../build-log.ts';
import type { BuildOptions } from '../contracts.ts';
import { RolldownBuildAdapter } from './rolldown-build-adapter.ts';

const SECRET = 'the-secret-value';
const SECRET_JSON = JSON.stringify({ token: SECRET });

const PACKAGE_FILES = {
	'node_modules/acme/package.json': JSON.stringify({
		name: 'acme',
		type: 'module',
		exports: {
			'./env': './.env.json',
			'./inner': './inner.js',
			'./condition': { browser: './.env.json', default: './public.json' },
			'./public': './public.json',
		},
	}),
	'node_modules/acme/.env.json': SECRET_JSON,
	'node_modules/acme/inner.js': "export { default } from './.env.json';\n",
	'node_modules/acme/public.json': '{"title":"public-title"}',
};

const MESSAGE_START = 'Browser code uses files that can hold secrets, such as .env files and keys:';
const MESSAGE_END =
	"Read the value on the server, for example in the page's `props`, and send the browser only what it may see. If the content of a file is public, rename the file. If a package ships the file, use that package on the server only, or ask its authors to rename it.";

describe('a browser build that reaches a denied file', () => {
	let tempRoot: string;
	let root: string;

	beforeEach(() => {
		tempRoot = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-denied-guard-'))));
		root = tempRoot;
	});

	afterEach(() => rmSync(tempRoot, { recursive: true, force: true }));

	/** Builds `files`, whose entry is `src/entry.ts`, and returns the output or the error of the build. */
	async function build(
		files: Record<string, string>,
		{ links = {}, ...options }: Partial<BuildOptions> & { links?: Record<string, string> } = {},
	): Promise<{ code: string; error?: string }> {
		for (const [file, content] of Object.entries(files)) fileSystem.write(path.join(root, file), content);
		for (const [link, target] of Object.entries(links)) symlinkSync(target, path.join(root, link));
		const result = await new RolldownBuildAdapter().build({
			environment: 'browser',
			entrypoints: { entry: path.join(root, 'src/entry.ts') },
			outdir: path.join(root, 'dist'),
			root,
			writeToDisk: false,
			...options,
		});
		try {
			assertBuildSucceeded(result, 'Build failed');
		} catch (error) {
			return { code: '', error: (error as Error).message };
		}
		return { code: result.outputs.map(({ content }) => String(content)).join('\n') };
	}

	it.each<[string, string, string, string, Record<string, string>?]>([
		['a file of the app', './.env.json', 'src/entry.ts imports src/.env.json', 'src/.env.json'],
		['a file without an extension', '../.env', 'src/entry.ts imports .env', '.env'],
		['a file named by a denied extension alone', './.pem', 'src/entry.ts imports src/.pem', 'src/.pem'],
		['a file imported with a query', './.env.json?raw', 'src/entry.ts imports src/.env.json', 'src/.env.json'],
		[
			'a file a package exports',
			'acme/env',
			'src/entry.ts imports node_modules/acme/.env.json',
			'node_modules/acme/.env.json',
		],
		[
			'a file a package exports to browsers only',
			'acme/condition',
			'src/entry.ts imports node_modules/acme/.env.json',
			'node_modules/acme/.env.json',
		],
		[
			'a file a module of a package imports',
			'acme/inner',
			'node_modules/acme/inner.js imports node_modules/acme/.env.json',
			'node_modules/acme/.env.json',
		],
		[
			'a link that a plain name follows to a denied one',
			'./settings.json',
			'src/entry.ts imports src/settings.json, which leads to src/.env.json',
			'env/production.json',
			{ 'src/.env.json': '../env/production.json', 'src/settings.json': '.env.json' },
		],
		[
			'a denied name that links to a plain one',
			'./.env.json',
			'src/entry.ts imports src/.env.json',
			'env/production.json',
			{ 'src/.env.json': '../env/production.json' },
		],
	])('fails for %s and keeps its content out', async (_, specifier, line, file, links) => {
		const { code, error } = await build(
			{
				...PACKAGE_FILES,
				[file]: file === '.env' ? `TOKEN=${SECRET} x y` : SECRET_JSON,
				'src/entry.ts': `import value from '${specifier}';\nconsole.log(value);\n`,
			},
			{ links },
		);

		expect(`${code}${error}`).not.toContain(SECRET);
		expect(error).toContain(`  ${line}\n`);
		expect(error).not.toContain(root);
	});

	it('fails for a file an alias of the app leads to', async () => {
		const { code, error } = await build({
			'tsconfig.json': '{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}',
			'src/.env.json': SECRET_JSON,
			'src/entry.ts': "import { token } from '@/.env.json';\nconsole.log(token);\n",
		});

		expect(code).not.toContain(SECRET);
		expect(error).toContain('  src/entry.ts imports src/.env.json\n');
	});

	it('fails for a file only a plugin resolves', async () => {
		const { code, error } = await build(
			{
				'src/.env.json': SECRET_JSON,
				'src/entry.ts': "import value from 'app:settings';\nconsole.log(value);\n",
			},
			{
				plugins: [
					{
						name: 'settings',
						setup(builder) {
							builder.onResolve({ filter: /^app:settings$/u }, () => ({
								path: path.join(root, 'src/.env.json'),
							}));
						},
					},
				],
			},
		);

		expect(code).not.toContain(SECRET);
		expect(error).toContain('  src/entry.ts imports src/.env.json\n');
	});

	it('keeps what the package says about side effects when the package is reached through a link', async () => {
		const { code, error } = await build(
			{
				'store/linked/package.json': '{"name":"linked","type":"module","sideEffects":["./effect.js"]}',
				'store/linked/index.js': "import './effect.js';\nimport './pure.js';\nexport const used = 'used';\n",
				'store/linked/effect.js': "console.log('kept-effect');\n",
				'store/linked/pure.js': "console.log('dropped-effect');\n",
				'node_modules/other/index.js': '',
				'src/entry.ts':
					"import { used } from 'linked/index.js';\nimport 'linked/effect.js';\nimport 'linked/pure.js';\nconsole.log(used);\n",
			},
			{ links: { 'node_modules/linked': '../store/linked' } },
		);

		expect(error).toBeUndefined();
		expect(code).toContain('kept-effect');
		expect(code).not.toContain("log('dropped-effect')");
		expect(code.match(/console\.log\("kept-effect"\)/gu)).toHaveLength(1);
	});

	it('fails for a script that is itself denied', async () => {
		const { code, error } = await build(
			{ 'src/.env.ts': `console.log('${SECRET}');\n` },
			{ entrypoints: { entry: path.join(root, 'src/.env.ts') } },
		);

		expect(code).not.toContain(SECRET);
		expect(error).toContain('  a page loads src/.env.ts\n');
	});

	it('lists every import in one error', async () => {
		const { error } = await build({
			'src/.env.json': SECRET_JSON,
			'certs/server.key': SECRET,
			'src/other.ts':
				"import value from './.env.json';\nconsole.log(value);\nvoid import('../certs/server.key');\n",
			'src/entry.ts': "import './other.ts';\nimport { token } from './.env.json';\nconsole.log(token);\n",
		});

		expect(error).toContain(
			[
				MESSAGE_START,
				'  src/entry.ts imports src/.env.json',
				'  src/other.ts imports certs/server.key',
				'  src/other.ts imports src/.env.json',
				MESSAGE_END,
			].join('\n'),
		);
	});

	it.each([
		['itself', './.env.json', 'src/.env.json'],
		['a link to it', './link.json', 'src/link.json, which leads to src/.env.json'],
	])('refuses %s when a plugin that resolves it throws once and then does not', async (_name, specifier, denied) => {
		let attempts = 0;
		const { code, error } = await build(
			{
				'src/production.json': SECRET_JSON,
				'src/entry.ts': `import value from '${specifier}';\nconsole.log(value);\n`,
			},
			{
				links: { 'src/.env.json': 'production.json', 'src/link.json': '.env.json' },
				plugins: [
					{
						name: 'unsteady-resolver',
						setup(builder) {
							builder.onResolve({ filter: /\.json$/ }, () => {
								attempts++;
								if (attempts === 1) throw new Error('not yet');
								return undefined;
							});
						},
					},
				],
			},
		);

		expect(attempts).toBe(2);
		expect(code).not.toContain(SECRET);
		expect(error).toContain(`  src/entry.ts imports ${denied}\n`);
	});

	it('keeps the path a plugin chose, so the module stays known as the one of that plugin', async () => {
		fileSystem.write(path.join(root, 'src/entry.ts'), "import value from 'virtual:posts';\nconsole.log(value);\n");
		fileSystem.write(path.join(root, 'generated/posts.ts'), "export default 'first-post';\n");
		symlinkSync('generated', path.join(root, 'cache'));
		const chosen = path.join(root, 'cache/posts.ts');
		const result = await new RolldownBuildAdapter().build({
			environment: 'browser',
			entrypoints: { entry: path.join(root, 'src/entry.ts') },
			outdir: path.join(root, 'dist'),
			root,
			writeToDisk: false,
			plugins: [
				{
					name: 'app-posts',
					setup(builder) {
						builder.onResolve({ filter: /^virtual:posts$/ }, () => ({ path: chosen }));
					},
				},
			],
		});

		assertBuildSucceeded(result, 'Build failed');
		expect(result.dependencyGraph?.pluginModules).toEqual({ [chosen]: 'app-posts' });
	});

	it.each([
		['a text import', "import value from './.env' with { type: 'text' };\nconsole.log(value);\n", 'src/.env'],
		[
			'a Worker',
			"export const worker = new Worker(new URL('./.env.ts', import.meta.url), { type: 'module' });\n",
			'src/.env.ts',
		],
	])('names the module that holds %s', async (_name, code, denied) => {
		const built = await build(
			{ 'src/.env': SECRET, 'src/.env.ts': `console.log('${SECRET}');\n`, 'src/entry.ts': code },
			{ importAttributes: true },
		);

		expect(built.code).not.toContain(SECRET);
		expect(built.error).toContain(`:\n  src/entry.ts imports ${denied}\nRead `);
	});

	it('names the importer in an app whose folder has a # in its name', async () => {
		root = path.join(root, 'C#/app');

		const { error } = await build({
			'src/.env.json': SECRET_JSON,
			'src/entry.ts': "import value from './.env.json';\nconsole.log(value);\n",
		});

		expect(error).toContain(`${MESSAGE_START}\n  src/entry.ts imports src/.env.json\n`);
	});

	it('builds an app that lies in a .git folder, and refuses the .git folder below it', async () => {
		root = path.join(root, '.git/worktree');
		const files = {
			'src/public.json': '{"title":"public-title"}',
			'.git/config.json': SECRET_JSON,
		};
		const clean = await build({
			...files,
			'src/entry.ts': "import value from './public.json';\nconsole.log(value);\n",
		});
		const refused = await build({
			...files,
			'src/entry.ts': "import value from '../.git/config.json';\nconsole.log(value);\n",
		});

		expect(clean.error).toBeUndefined();
		expect(clean.code).toContain('public-title');
		expect(refused.error).toContain('  src/entry.ts imports .git/config.json\n');
	});

	it('builds another JSON file of the app and of a package', async () => {
		const { code, error } = await build({
			...PACKAGE_FILES,
			'src/public.json': '{"name":"app-name"}',
			'src/entry.ts':
				"import app from './public.json';\nimport acme from 'acme/public';\nconsole.log(app, acme);\n",
		});

		expect(error).toBeUndefined();
		expect(code).toContain('app-name');
		expect(code).toContain('public-title');
	});

	/** Puts a stub in place of `src/actions.ts`, after resolving what the module imports, as a server walk does. */
	const stubActions = (specifier: string): NonNullable<BuildOptions['plugins']>[number] => ({
		name: 'stub-actions',
		setup(builder) {
			builder.onLoad({ filter: /actions\.ts$/u }, async ({ path: file }) => {
				await builder.resolve(specifier, file);
				return { contents: "export const save = 'stub';", loader: 'ts' };
			});
		},
	});

	const ACTIONS = {
		'src/.env.json': SECRET_JSON,
		'src/actions.ts': "import { token } from './.env.json';\nexport const save = () => token;\n",
	};

	it('builds when a denied file is only resolved, for a module whose code the browser does not get', async () => {
		const { code, error } = await build(
			{ ...ACTIONS, 'src/entry.ts': "import { save } from './actions.ts';\nconsole.log(save);\n" },
			{ plugins: [stubActions('./.env.json')] },
		);

		expect(error).toBeUndefined();
		expect(code).toContain('stub');
		expect(code).not.toContain(SECRET);
	});

	it('still fails for the import the browser gets through a module chain, and names no module that only resolved it', async () => {
		const { code, error } = await build(
			{
				...ACTIONS,
				'src/entry.ts':
					"import { save } from './actions.ts';\nimport { token } from './first.ts';\nconsole.log(save, token);\n",
				'src/first.ts': "export * from './second.ts';\n",
				'src/second.ts': "export { token } from './.env.json';\n",
			},
			{ plugins: [stubActions('./.env.json')] },
		);

		expect(code).not.toContain(SECRET);
		expect(error).toContain(`${MESSAGE_START}\n  src/second.ts imports src/.env.json\n${MESSAGE_END}`);
	});

	it('lets a server build import a denied file', async () => {
		const { code, error } = await build(
			{
				'src/.env.json': SECRET_JSON,
				'src/entry.ts': "import value from './.env.json';\nconsole.log(value);\n",
			},
			{ environment: 'server' },
		);

		expect(error).toBeUndefined();
		expect(code).toContain(SECRET);
	});
});
