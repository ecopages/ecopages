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
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jscodeshift from 'jscodeshift';
import prettier from 'prettier';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readWholePaths } from '../cli.ts';
import transform from './migrate-react-html-template.ts';
import { PATHS_ENV } from './react-document-plan.ts';

const fixturesDir = path.join(
	path.dirname(fileURLToPath(import.meta.url)),
	'__fixtures__',
	'migrate-react-html-template',
);
const j = jscodeshift.withParser('tsx');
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

/** Runs the transform over the sources of the app in `order`, writing each file before the next one is read. */
function runOver(dir: string, order: string[], paths = ['src']): { changed: string[]; reports: string[] } {
	vi.stubEnv(PATHS_ENV, JSON.stringify(paths.map((name) => path.join(dir, name))));
	const changed: string[] = [];
	const reports: string[] = [];
	for (const name of order) {
		const file = path.join(dir, name);
		const report = (message: string) => void reports.push(`${name}: ${message}`);
		const result = transform(
			{ path: file, source: readFileSync(file, 'utf-8') },
			{ j, jscodeshift: j, stats: () => {}, report },
		);
		if (result === null) continue;
		writeFileSync(file, result);
		changed.push(name);
	}
	return { changed, reports };
}

function migrate(files: Files, paths?: string[]) {
	const dir = createApp(files);
	const sources = Object.keys(files).filter((name) => /^src\/.*\.[jt]sx?$/.test(name));
	return { ...runOver(dir, sources, paths), read: (name: string) => readFileSync(path.join(dir, name), 'utf-8') };
}

async function format(source: string): Promise<string> {
	const config = await prettier.resolveConfig('fixture.tsx');
	return prettier.format(source, { ...config, parser: 'typescript' });
}

const readFixture = (name: string) => readFileSync(path.join(fixturesDir, name), 'utf-8');

describe('migrate-react-html-template', () => {
	describe.each(readdirSync(fixturesDir))('the %s template', (template) => {
		const files = {
			[HTML]: readFixture(`${template}/html.input.tsx`),
			[LAYOUT]: readFixture(`${template}/base-layout.input.tsx`),
		};

		it.each([
			['the Html template first', [HTML, LAYOUT]],
			['the Layout first', [LAYOUT, HTML]],
		])('migrates with %s, and changes nothing in a second run', async (_name, order) => {
			const layoutOutput = `${template}/base-layout.output.tsx`;
			const movesBody = existsSync(path.join(fixturesDir, layoutOutput));
			const dir = createApp(files);

			const first = runOver(dir, order);

			expect(first.reports).toEqual([]);
			expect(await format(readFileSync(path.join(dir, HTML), 'utf-8'))).toBe(
				readFixture(`${template}/html.output.tsx`),
			);
			expect(await format(readFileSync(path.join(dir, LAYOUT), 'utf-8'))).toBe(
				readFixture(movesBody ? layoutOutput : `${template}/base-layout.input.tsx`),
			);
			expect(runOver(dir, order)).toEqual({ changed: [], reports: [] });
		});
	});

	describe('EcoPropsScript', () => {
		it('removes an aliased import, and keeps what else the import and the parameters hold', () => {
			const { read, reports } = migrate({
				[HTML]: `import { ecoRouter, EcoPropsScript as Data, type Options } from '@ecopages/react-router';
${htmlOf('<head><title>{pageProps.title}</title><Data data={pageProps} moduleUrl={pageModuleUrl} /></head>\n\t\t\t<body>{children}</body>', 'children, pageModuleUrl, pageProps')}`,
			});

			expect(read(HTML)).toContain("import { ecoRouter, type Options } from '@ecopages/react-router';");
			expect(read(HTML)).toContain('({ children, pageProps }) =>');
			expect(read(HTML)).toContain('<head><title>{pageProps.title}</title></head>');
			expect(reports).toEqual([]);
		});

		it('removes a script behind a condition, and the parameters when nothing else is left', () => {
			const { read } = migrate({
				'src/includes/data.tsx': `import { EcoPropsScript } from '@ecopages/react-router';
export const Data = ({ pageProps, pageModuleUrl }) => <head>{hasRouter && <EcoPropsScript data={pageProps} moduleUrl={pageModuleUrl} />}</head>;
`,
			});

			expect(read('src/includes/data.tsx')).toBe('export const Data = ({  }) => <head></head>;\n');
		});

		it('leaves and reports a use it cannot take out, and a prop that is passed on', () => {
			const element = '<EcoPropsScript data={pageProps} moduleUrl={pageModuleUrl} />';
			const data = `import { EcoPropsScript } from '@ecopages/react-router';\nexport const Data = ({ pageProps, pageModuleUrl }) => ${element};\n`;
			const { changed, reports } = migrate({
				'src/includes/data.tsx': data,
				[HTML]: htmlOf(
					'<Head url={pageModuleUrl} />\n\t\t\t<body>{children}</body>',
					'children, pageModuleUrl',
				),
			});

			expect(changed).toEqual([]);
			expect(reports).toEqual([
				expect.stringContaining('data.tsx: EcoPropsScript is gone'),
				expect.stringContaining('data.tsx: pageModuleUrl is gone'),
				expect.stringContaining('html.tsx: pageModuleUrl is gone'),
			]);
		});

		it('leaves an EcoPropsScript of another module', () => {
			expect(
				migrate({
					'src/data.tsx':
						"import { EcoPropsScript } from './own';\nexport const a = <p><EcoPropsScript /></p>;\n",
				}).changed,
			).toEqual([]);
		});
	});

	describe('<body>', () => {
		const template = htmlOf('<Head />\n\t\t\t{children}');

		it('makes a fragment of the <body> of a Layout when the Html template has one already', () => {
			const { read, changed } = migrate({
				[HTML]: htmlOf('<Head />\n\t\t\t<body>{children}</body>'),
				[LAYOUT]: layoutOf(),
			});

			expect(changed).toEqual([LAYOUT]);
			expect(read(LAYOUT)).toContain('<>\n\t\t<main>{children}</main>\n\t</>');
		});

		it.each<[string, Files, string]>([
			[
				'a <body> with attributes',
				{ [LAYOUT]: layoutOf('<body className="site">') },
				'base-layout.tsx: its <body> on line 3 has attributes',
			],
			[
				'a Layout of another Integration',
				{ [LAYOUT]: layoutOf(), 'src/layouts/other.kita.tsx': layoutOf('<body>', '@kitajs/html') },
				'src/layouts/other.kita.tsx: it renders <body> and is not clearly a React file',
			],
			[
				'a Layout written as a tagged template',
				{ [LAYOUT]: layoutOf(), 'src/layouts/lit.ts': 'export const L = (c) => html`<body>${c}</body>`;' },
				'src/layouts/lit.ts: it writes <body> without JSX',
			],
			[
				'a Layout of a package',
				{
					'src/pages/index.tsx':
						"import { SiteLayout } from '@acme/ui';\nexport default eco.page({ layout: SiteLayout });",
				},
				'src/pages/index.tsx: it uses a Layout of @acme/ui',
			],
			['a MDX page with <body>', { 'src/pages/a.mdx': '<body>Hi</body>' }, 'src/pages/a.mdx: it renders <body>'],
			[
				'content after the children in <html>',
				{ [HTML]: htmlOf('<Head />\n\t\t\t{children}\n\t\t\t<footer />'), [LAYOUT]: layoutOf() },
				'its <html> holds more than a head and {children}',
			],
			[
				'a config it cannot read',
				{ 'eco.config.ts': configOf('reactPlugin(options)'), [LAYOUT]: layoutOf() },
				'eco.config.ts does not say in plain values',
			],
			[
				'a file it cannot parse',
				{ [LAYOUT]: layoutOf(), 'src/broken.ts': 'const body = (' },
				'a file cannot be parsed',
			],
		])('changes no file and names the reason with %s', (_name, files, reason) => {
			const { changed, reports } = migrate({
				[HTML]: template,
				...files,
				'src/broken.ts': files['src/broken.ts'] ?? '',
			});

			expect(changed).toEqual([]);
			expect(reports.length).toBeGreaterThan(0);
			for (const report of reports) expect(report).toContain(reason);
			expect(reports.some((report) => report.startsWith(HTML))).toBe(true);
		});

		it('changes no file when the run does not cover both halves', () => {
			const { changed, reports } = migrate({ [HTML]: template, [LAYOUT]: layoutOf() }, ['src/layouts']);

			expect(changed).toEqual([]);
			expect(reports).toEqual([
				expect.stringContaining('src/includes/html.tsx is not in the paths of this run'),
				expect.stringContaining('src/includes/html.tsx is not in the paths of this run'),
			]);
		});

		it.each([
			['React does not hydrate', configOf('reactPlugin()'), layoutOf()],
			['there is no React', configOf('kitajsPlugin()'), layoutOf('<body>', '@kitajs/html')],
		])('leaves an app where %s, and reports nothing', (_name, config, layout) => {
			const files = { 'eco.config.ts': config, [HTML]: template, [LAYOUT]: layout };

			expect(migrate(files)).toMatchObject({ changed: [], reports: [] });
		});

		it('leaves the Layouts of other Integrations beside a React Page that hydrates', () => {
			const { changed, reports } = migrate({
				'eco.config.ts': configOf('kitajsPlugin(), reactPlugin({ explicitGraph: true })'),
				'src/includes/html.kita.tsx': htmlOf('<Head />\n\t\t\t<body>{children}</body>'),
				'src/layouts/other.kita.tsx': layoutOf('<body>', '@kitajs/html'),
				[LAYOUT]: layoutOf(),
			});

			expect(changed).toEqual([LAYOUT]);
			expect(reports).toEqual([]);
		});

		it('ignores <body> in text and code samples', () => {
			const { changed, reports } = migrate({
				[HTML]: template,
				'src/pages/a.mdx': 'The `<body>` tag:\n\n```html\n<body></body>\n```\n',
				'src/pages/index.tsx': "/** Renders in <body>. */\nexport const text = '<body>';",
			});

			expect(changed).toEqual([HTML]);
			expect(reports).toEqual([]);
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
