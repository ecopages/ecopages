import { spawnSync } from 'node:child_process';
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readFileSync,
	readdirSync,
	realpathSync,
	rmSync,
	writeFileSync,
} from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jscodeshift from 'jscodeshift';
import prettier from 'prettier';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readWholePaths } from '../cli.ts';
import transform, { PLAN_ENV } from './migrate-react-html-template.ts';
import { planDocument } from './react-document-plan.ts';

const fixturesDir = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	'__fixtures__',
	'migrate-react-html-template',
);
const j = jscodeshift.withParser('tsx');
const cli = fileURLToPath(new URL('../cli.ts', import.meta.url));
const transformFile = fileURLToPath(new URL('./migrate-react-html-template.ts', import.meta.url));
const jscodeshiftBin = createRequire(import.meta.url).resolve('jscodeshift/bin/jscodeshift.js');
const HTML = 'src/includes/html.tsx';
const LAYOUT = 'src/layouts/base-layout.tsx';

type Files = Record<string, string>;

const configOf = (
	plugins = 'reactPlugin({ router: ecoRouter() })',
) => `import { defineConfig } from '@ecopages/core/config';
import { reactPlugin } from '@ecopages/react';
import { ecoRouter } from '@ecopages/react-router';
export default defineConfig({ integrations: [${plugins}] });
`;

const htmlOf = (content: string, props = 'children') => `import type { ReactNode } from 'react';
export default eco.html<ReactNode>({
	render: ({ ${props} }) => (
		<html>
			${content}
		</html>
	),
});
`;

const layoutOf = (open = '<body>', from = 'react') => `import type { ReactNode } from '${from}';
export const BaseLayout = ({ children }: { children: ReactNode }) => (
	${open}
		<main>{children}</main>
	</body>
);
`;

const pageOf = (layout: string, from: string) => `import { Whole } from '${from}';
export default eco.page({ layout: ${layout}, render: () => null });
`;

const documentOf = (body: string) => `import type { ReactNode } from 'react';
export const Whole = ({ children }: { children: ReactNode }) => (
	<html>
		<head />
		${body}{children}</body>
	</html>
);
`;

const script = '<EcoPropsScript data={pageProps} moduleUrl={pageModuleUrl} />';
const toWrap = htmlOf('<Head />\n\t\t\t{children}');
const done = htmlOf('<Head />\n\t\t\t<body>{children}</body>');

const appDirs: string[] = [];

afterEach(() => {
	vi.unstubAllEnvs();
	for (const dir of appDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function createApp(files: Files): string {
	const dir = realpathSync(mkdtempSync(path.join(tmpdir(), 'codemod-react-html-')));
	appDirs.push(dir);
	for (const [name, source] of Object.entries({ 'eco.config.ts': configOf(), ...files })) {
		mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
		writeFileSync(path.join(dir, name), source);
	}
	return dir;
}

type Run = { changed: string[]; output: string };

/** Runs the published entry point, so jscodeshift spreads the files over several workers. */
function runCli(dir: string, args: string[] = []): Run {
	const before = readSources(dir);
	const { stdout, stderr } = spawnSync(process.execPath, [cli, 'migrate-react-html-template', '--cpus=2', ...args], {
		cwd: dir,
		encoding: 'utf-8',
	});
	return { changed: changedSince(dir, before), output: `${stdout}${stderr}` };
}

const readSources = (dir: string): Files =>
	Object.fromEntries(
		readdirSync(path.join(dir, 'src'), { recursive: true, withFileTypes: true })
			.filter((entry) => entry.isFile())
			.map((entry) => path.join(entry.parentPath, entry.name))
			.map((file) => [path.relative(dir, file), readFileSync(file, 'utf-8')]),
	);

function changedSince(dir: string, before: Files): string[] {
	return Object.entries(readSources(dir))
		.filter(([name, source]) => before[name] !== source)
		.map(([name]) => name)
		.sort();
}

/** Plans and transforms as the CLI does, without starting workers. */
function runInProcess(dir: string): Run {
	const before = readSources(dir);
	const { note, ...plan } = planDocument(dir, [path.join(dir, 'src')]);
	vi.stubEnv(PLAN_ENV, JSON.stringify(plan));
	const output = [note ?? ''];
	for (const name of Object.keys(before).filter((file) => /\.[jt]sx?$/.test(file))) {
		const file = path.join(dir, name);
		const report = (message: string) => void output.push(`${name} ${message}`);
		try {
			const result = transform(
				{ path: file, source: before[name] },
				{ j, jscodeshift: j, stats: () => {}, report },
			);
			if (result !== null) writeFileSync(file, result);
		} catch (error) {
			output.push(`${name} ${error}`);
		}
	}
	return { changed: changedSince(dir, before), output: output.join('\n') };
}

function migrate(files: Files, run = runInProcess) {
	const dir = createApp(files);
	return { dir, ...run(dir), read: (name: string) => readFileSync(path.join(dir, name), 'utf-8') };
}

async function format(source: string): Promise<string> {
	const config = await prettier.resolveConfig('fixture.tsx');
	return prettier.format(source, { ...config, parser: 'typescript' });
}

const readFixture = (name: string) => readFileSync(path.join(fixturesDir, name), 'utf-8');

describe('migrate-react-html-template', () => {
	it.each(readdirSync(fixturesDir))(
		'migrates the %s template, and changes nothing in a second run',
		async (template) => {
			const layoutOutput = `${template}/base-layout.output.tsx`;
			const movesBody = existsSync(path.join(fixturesDir, layoutOutput));
			const { dir, changed, read } = migrate({
				[HTML]: readFixture(`${template}/html.input.tsx`),
				[LAYOUT]: readFixture(`${template}/base-layout.input.tsx`),
			});

			expect(changed).toEqual(movesBody ? [HTML, LAYOUT] : [HTML]);
			expect(await format(read(HTML))).toBe(readFixture(`${template}/html.output.tsx`));
			expect(await format(read(LAYOUT))).toBe(
				readFixture(movesBody ? layoutOutput : `${template}/base-layout.input.tsx`),
			);
			expect(runInProcess(dir).changed).toEqual([]);
		},
	);

	describe('EcoPropsScript', () => {
		it('removes an aliased import, and keeps what else the import and the parameters hold', () => {
			const { read } = migrate({
				[HTML]: `import { ecoRouter, EcoPropsScript as Data, type Options } from '@ecopages/react-router';
${htmlOf('<head><title>{pageProps.title}</title><Data data={pageProps} moduleUrl={pageModuleUrl} /></head>\n\t\t\t<body>{children}</body>', 'children, pageModuleUrl, pageProps')}`,
			});

			expect(read(HTML)).toContain("import { ecoRouter, type Options } from '@ecopages/react-router';");
			expect(read(HTML)).toContain('({ children, pageProps }) =>');
			expect(read(HTML)).toContain('<head><title>{pageProps.title}</title></head>');
		});

		it('keeps the comments above the import it removes', () => {
			const { read } = migrate({
				'src/includes/data.tsx': `/** @license Acme */
/** @jsxImportSource react */
import { EcoPropsScript } from '@ecopages/react-router';
export const Data = ({ pageProps, pageModuleUrl }) => <head>{hasRouter && <EcoPropsScript data={pageProps} moduleUrl={pageModuleUrl} />}</head>;
`,
			});

			expect(read('src/includes/data.tsx')).toBe(`/** @license Acme */
/** @jsxImportSource react */
export const Data = ({  }) => <head></head>;
`);
		});

		it('leaves and reports a use it cannot take out, and a prop that is passed on', () => {
			const { changed, output } = migrate({
				'src/includes/data.tsx': `import { EcoPropsScript } from '@ecopages/react-router';\nexport const Data = ({ pageProps, pageModuleUrl }) => ${script};\n`,
				[HTML]: htmlOf(
					'<Head url={pageModuleUrl} />\n\t\t\t<body>{children}</body>',
					'children, pageModuleUrl',
				),
			});

			expect(changed).toEqual([]);
			expect(output).toMatch(/data\.tsx.*EcoPropsScript is gone/);
			expect(output).toMatch(/data\.tsx.*pageModuleUrl is gone/);
			expect(output).toMatch(/html\.tsx.*pageModuleUrl is gone/);
		});

		it('leaves an EcoPropsScript of another module', () => {
			const source = "import { EcoPropsScript } from './own';\nexport const a = <p><EcoPropsScript /></p>;\n";

			expect(migrate({ [HTML]: done, 'src/data.tsx': source }).changed).toEqual([]);
		});
	});

	describe('<body>', () => {
		it.each([
			['the script after the children', 'EcoPropsScript', `{children}${script}`],
			['an aliased script', 'EcoPropsScript as Data', `${script.replace('EcoPropsScript', 'Data')}{children}`],
			['the script behind a condition', 'EcoPropsScript', `{pageProps && ${script}}{children}`],
		])('moves with two workers when <html> holds %s', (_name, specifier, content) => {
			const { changed, read } = migrate(
				{
					[HTML]: `import { ${specifier} } from '@ecopages/react-router';\n${htmlOf(`<Head />${content}`, 'children, pageProps, pageModuleUrl')}`,
					[LAYOUT]: layoutOf(),
				},
				runCli,
			);

			expect(changed).toEqual([HTML, LAYOUT]);
			expect(read(HTML)).toContain('<Head /><body>{children}</body>\n');
			expect(read(HTML)).toContain('({ children }) =>');
			expect(read(LAYOUT)).not.toContain('body');
		});

		it('becomes a fragment in the Layout when the Html template has one already', () => {
			const { read, changed } = migrate({ [HTML]: done, [LAYOUT]: layoutOf() });

			expect(changed).toEqual([LAYOUT]);
			expect(read(LAYOUT)).toContain('<>\n\t\t<main>{children}</main>\n\t</>');
		});

		it.each<[string, Files, string]>([
			[
				'a <body> with attributes',
				{ [LAYOUT]: layoutOf('<body className="site">') },
				`${LAYOUT}: its <body> has attributes`,
			],
			[
				'a Layout of another Integration',
				{ 'src/layouts/other.kita.tsx': layoutOf('<body>', '@kitajs/html') },
				'src/layouts/other.kita.tsx: it renders <body> and is not clearly a React file',
			],
			[
				'a Layout written as a tagged template',
				{ 'src/layouts/lit.ts': 'export const L = (c) => html`<body>${c}</body>`;' },
				'src/layouts/lit.ts: it writes <body> without JSX',
			],
			[
				'a Layout that renders <html>',
				{
					'src/layouts/whole.tsx': documentOf('<body>'),
					'src/pages/index.tsx': pageOf('Whole', '../layouts/whole'),
				},
				'src/layouts/whole.tsx: it is a Layout and renders <html>',
			],
			[
				'a Layout that renders <html> and a <body> with attributes',
				{
					'src/ui/frame.tsx': documentOf('<body className="site">'),
					'src/pages/index.tsx': pageOf('{ component: Whole }', '@/ui/frame'),
				},
				'src/ui/frame.tsx: it is a Layout and renders <html>',
			],
			[
				'<body> in a file that is no Layout',
				{ 'src/emails/welcome.tsx': layoutOf() },
				'src/emails/welcome.tsx: it renders <body> and is not clearly a Layout',
			],
			[
				'a Layout of a package',
				{ 'src/pages/index.tsx': pageOf('Whole', '@acme/ui') },
				'src/pages/index.tsx: it uses a Layout of @acme/ui',
			],
			[
				'a Layout of a package behind another one',
				{
					[LAYOUT]: layoutOf('<>', 'react').replace('</body>', '</>'),
					'src/pages/index.tsx': `import { BaseLayout } from '../layouts/base-layout';\n${pageOf('[BaseLayout, { component: Whole }]', '@acme/ui')}`,
				},
				'src/pages/index.tsx: it uses a Layout of @acme/ui',
			],
			[
				'a Layout of a package that a file passes on',
				{
					'src/layouts/index.ts': "export { SiteLayout as Whole } from '@acme/ui';",
					'src/pages/index.tsx': pageOf('Whole', '@/layouts'),
				},
				'src/layouts/index.ts: it uses a Layout of @acme/ui',
			],
			[
				'a Layout from outside the source folder',
				{ 'shared/whole.tsx': layoutOf(), 'src/pages/index.tsx': pageOf('Whole', '../../shared/whole') },
				'src/pages/index.tsx: it uses a Layout of ../../shared/whole',
			],
			[
				'a Layout of a package in MDX',
				{
					'src/pages/a.mdx':
						"import { Site } from '@acme/ui';\n\nexport const config = {\n\tlayout: Site,\n};\n\n# Hi\n",
				},
				'src/pages/a.mdx: it uses a Layout of @acme/ui',
			],
			['<body> in MDX', { 'src/pages/a.mdx': '<body>Hi</body>' }, 'src/pages/a.mdx: it renders <body>'],
			[
				'other content in <html>',
				{ [HTML]: htmlOf('<Head />\n\t\t\t{children}\n\t\t\t<footer />') },
				`${HTML}: its <html> holds more than a head and {children}`,
			],
			[
				'a <body> without the children in the Html template',
				{ [HTML]: htmlOf('<Head />\n\t\t\t<body />') },
				`${HTML}: its <body> does not hold {children}`,
			],
			[
				'options it cannot read',
				{ 'eco.config.ts': configOf('reactPlugin(options)') },
				'eco.config.ts: it does not show whether React Pages hydrate',
			],
			[
				'no reactPlugin in the config',
				{ 'eco.config.ts': configOf('...integrations') },
				'eco.config.ts: it does not show whether React Pages hydrate',
			],
			['a file it cannot parse', { 'src/broken.ts': 'const layout = (' }, 'src/broken.ts: it cannot be parsed'],
		])('stays in every file, with the reason, for %s', (_name, files, reason) => {
			const app = { [HTML]: toWrap, [LAYOUT]: layoutOf(), ...files };
			const { changed, output, read } = migrate(app);

			expect(changed).toEqual([]);
			expect(output).toContain(reason);
			expect(output).toContain(`Render <body>{children}</body> in ${HTML}`);
			expect(output).not.toContain('undefined');
			expect(read(LAYOUT)).toBe(app[LAYOUT]);
		});

		it.each<[string, Files]>([
			[
				'a cast in a .ts file, which tsx cannot parse',
				{ 'src/lib/layout.ts': 'export const layout = <string>body;\nexport const id = <T>(x: T) => x;' },
			],
			['calls that only end in h', { 'src/lib/keys.ts': "keys.push('body');\nname.match('body');" }],
			['an email that is a whole document', { 'src/emails/welcome.tsx': documentOf('<body className="mail">') }],
			[
				'<body> in text and code samples',
				{
					'src/pages/a.mdx': 'The `<body>` tag:\n\n```html\n<body></body>\n```\n',
					'src/pages/text.tsx': "/** Renders in <body>. */\nexport const text = '<body>';",
				},
			],
			[
				'a Layout and helpers of its own',
				{
					'src/pages/index.tsx': `import { withBasePath } from '@ecopages/core';\nimport { BaseLayout } from '@/layouts/base-layout';\nexport default eco.page({ layout: { component: BaseLayout, props: () => ({ href: withBasePath('/') }) } });`,
				},
			],
		])('moves beside %s', (_name, files) => {
			expect(migrate({ [HTML]: toWrap, [LAYOUT]: layoutOf(), ...files }).changed).toEqual([HTML, LAYOUT]);
		});

		it('stays when the run leaves out one of the files', () => {
			const { dir, changed, output } = migrate({ [HTML]: toWrap, [LAYOUT]: layoutOf() }, (dir) =>
				runCli(dir, ['src/layouts']),
			);

			expect(changed).toEqual([]);
			expect(output).toContain(`${HTML}: it is not in the paths of this run`);
			expect(runCli(dir, ['--ignore-pattern=**/layouts/**']).changed).toEqual([]);
		});

		it('stays when jscodeshift runs the transform without the CLI, and says so', () => {
			const { changed, output } = migrate({ [HTML]: toWrap, [LAYOUT]: layoutOf() }, (dir) => {
				const before = readSources(dir);
				const { stdout } = spawnSync(
					process.execPath,
					[jscodeshiftBin, '-t', transformFile, '--parser=tsx', '--extensions=tsx', 'src'],
					{ cwd: dir, encoding: 'utf-8' },
				);
				return { changed: changedSince(dir, before), output: stdout };
			});

			expect(changed).toEqual([]);
			expect(output).toMatch(/base-layout\.tsx.*npx @ecopages\/codemod migrate-react-html-template/);
		});

		it('stays, and nothing is printed, when React does not hydrate', () => {
			const { changed, output } = migrate({
				'eco.config.ts': configOf('reactPlugin()'),
				[HTML]: toWrap,
				[LAYOUT]: layoutOf(),
			});

			expect(changed).toEqual([]);
			expect(output).not.toContain('<body>');
		});
	});

	it.each([
		[[], ['src']],
		[['--dry', '--print'], ['src']],
		[['app/src', '-d'], ['app/src']],
		[['--ignore-pattern=**/layouts/**'], []],
		[['--parser', 'tsx', 'src'], []],
	])('counts on the files of %j only when no option can leave one out', (args, expected) => {
		expect(readWholePaths(args)).toEqual(expected.map((name) => path.resolve(name)));
	});
});
