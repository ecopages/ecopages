import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import jscodeshift from 'jscodeshift';
import prettier from 'prettier';
import { describe, expect, it } from 'vitest';
import transform from './migrate-react-html-template.ts';

const fixturesDir = fileURLToPath(new URL('./__fixtures__/migrate-react-html-template', import.meta.url));
const cli = fileURLToPath(new URL('../cli.ts', import.meta.url));
const j = jscodeshift.withParser('tsx');

/** The command starts several processes in turn, which can take over 5 seconds on a busy machine. */
const COMMAND_TIMEOUT_MS = 30_000;

const format = (source: string) => prettier.format(source, { parser: 'typescript', singleQuote: true, useTabs: true });

function migrate(source: string, file = 'src/includes/html.tsx') {
	const reports: string[] = [];
	const report = (message: string) => void reports.push(message);
	const output = transform({ path: file, source }, { j, jscodeshift: j, stats: () => {}, report });
	return { output, reports };
}

const templateOf = (
	parameters: string,
	specifiers = 'EcoPropsScript',
) => `import { ${specifiers} } from '@ecopages/react-router';
export const Html = ({ ${parameters} }) => (
	<html>
		<head><EcoPropsScript data={pageProps} moduleUrl={pageModuleUrl} /></head>
		{children}
	</html>
);
`;

describe('migrate-react-html-template', () => {
	it.each(['blog-react', 'react-better-auth'])('migrates the Html template of %s', async (template) => {
		const read = (name: string) => readFileSync(path.join(fixturesDir, template, name), 'utf-8');
		const { output, reports } = migrate(read('html.input.tsx'));

		expect(await format(output as string)).toBe(await format(read('html.output.tsx')));
		expect(reports).toEqual([]);
		expect(migrate(output as string)).toEqual({ output: null, reports: [] });
	});

	it('changes nothing but the script, its import and its parameters', () => {
		expect(migrate(templateOf('children, pageModuleUrl, pageProps')).output)
			.toBe(`export const Html = ({ children }) => (
	<html>
		<head></head>
		{children}
	</html>
);
`);
	});

	it('leaves <body> in a Layout', () => {
		const layout = 'export const Layout = ({ children }) => <body><main>{children}</main></body>;\n';

		expect(migrate(layout)).toEqual({ output: null, reports: [] });
		expect(migrate(`${layout}${templateOf('children, pageProps, pageModuleUrl')}`).output).toContain(layout);
	});

	it('removes an aliased import, and keeps what else the import and the parameters hold', () => {
		const { output, reports } =
			migrate(`import { ecoRouter, EcoPropsScript as Data, type Options } from '@ecopages/react-router';
export const Html = ({ children, pageModuleUrl, pageProps }) => (
	<head><title>{pageProps.title}</title>{ready && <Data data={pageProps} moduleUrl={pageModuleUrl} />}</head>
);
`);

		expect(output).toBe(`import { ecoRouter, type Options } from '@ecopages/react-router';
export const Html = ({ children, pageProps }) => (
	<head><title>{pageProps.title}</title></head>
);
`);
		expect(reports).toEqual([]);
	});

	it('keeps the import beside a default import', () => {
		const { output } = migrate(templateOf('pageProps, pageModuleUrl').replace('import {', 'import Router, {'));

		expect(output).toContain("import Router from '@ecopages/react-router';");
		expect(output).toContain('Html = ({ }) =>');
	});

	describe('comments', () => {
		it('keeps those above an import it removes', () => {
			const header = '/** @license Acme */\n/** @jsxImportSource react */\n';

			expect(migrate(`${header}${templateOf('pageProps, pageModuleUrl')}`).output).toMatch(
				/^\/\*\* @license Acme \*\/\n\/\*\* @jsxImportSource react \*\/\nexport const Html/,
			);
		});

		it('keeps those of the neighbours of a removed item', () => {
			const { output } = migrate(
				templateOf(
					'\n\tchildren, // the Page\n\tpageProps, // data, for the script\n\t/** Set per route. */\n\tlanguage,\n\tpageModuleUrl,\n\t// Last, by habit\n',
					'\n\tEcoPropsScript,\n\t// navigation is configured in eco.config\n\tecoRouter,\n',
				),
			);

			expect(output).toContain('import { \n\t// navigation is configured in eco.config\n\tecoRouter,\n } from');
			expect(output).toContain(
				'({ \n\tchildren, // the Page\n\t// data, for the script\n\t/** Set per route. */\n\tlanguage,\n\t// Last, by habit\n }) =>',
			);
		});

		it.each([
			[
				'before the last item',
				'children /* a, b */, // the Page\n\tpageProps, pageModuleUrl',
				['/* a, b */', '// the Page'],
			],
			[
				'between removed items',
				'children, pageProps /* data */, // next, url\n\tpageModuleUrl',
				['/* data */', '// next, url'],
			],
			['before the comma', 'pageProps, pageModuleUrl // url\n\t, children', ['// url']],
		])('keeps one %s, in code that still parses', async (_name, parameters, comments) => {
			const output = migrate(templateOf(parameters)).output as string;

			for (const comment of comments) expect(output).toContain(comment);
			expect(output).not.toMatch(/pageProps|pageModuleUrl/);
			await expect(format(output)).resolves.toMatch(/\bchildren\b/);
		});

		it('keeps CRLF line endings', () => {
			const source = templateOf('\n\tchildren,\n\tpageProps,\n\tpageModuleUrl,\n').replaceAll('\n', '\r\n');

			expect(migrate(source).output).toContain('({ \r\n\tchildren,\r\n }) =>');
		});
	});

	describe('reports, and leaves', () => {
		it.each([
			[
				'a namespace import',
				"import * as R from '@ecopages/react-router';\nexport const Data = () => <p><R.EcoPropsScript /></p>;\n",
				'EcoPropsScript is gone, and this file still names it (line 2)',
			],
			[
				'a re-export',
				"export { EcoPropsScript as Data } from '@ecopages/react-router';\n",
				'EcoPropsScript is gone',
			],
			[
				'pageModuleUrl passed on',
				'export const Html = ({ pageModuleUrl }) => <Head url={pageModuleUrl} />;\n',
				'pageModuleUrl is gone, and this file still names it (line 1)',
			],
			[
				'pageModuleUrl read from props',
				'export const url = (props) => props.pageModuleUrl;\n',
				'pageModuleUrl is gone',
			],
			['pageModuleUrl in a type', 'type Props = {\n\tpageModuleUrl?: string;\n};\n', '(line 2)'],
			[
				'pageModuleUrl in a string',
				"type Props = Pick<HtmlTemplateProps, 'pageModuleUrl'>;\n",
				'pageModuleUrl is gone',
			],
		])('%s', (_name, source, report) => {
			const { output, reports } = migrate(source);

			expect(output).toBeNull();
			expect(reports).toHaveLength(1);
			expect(reports[0]).toContain(report);
		});

		it('a use that is not a child of JSX, with its import and parameters', () => {
			const { output, reports } = migrate(
				"import { EcoPropsScript } from '@ecopages/react-router';\nexport const Data = ({ pageProps, pageModuleUrl }) => <EcoPropsScript data={pageProps} moduleUrl={pageModuleUrl} />;\n",
			);

			expect(output).toBeNull();
			expect(reports.join('\n')).toMatch(/EcoPropsScript is gone.*line 1, 2[\s\S]*pageModuleUrl is gone.*line 2/);
		});

		it('names the line in the migrated file', () => {
			const { output, reports } = migrate(
				`${templateOf('children, pageProps, pageModuleUrl')}export const url = (props) => props.pageModuleUrl;\n`,
			);

			const line = (output as string).split('\n').findIndex((text) => text.includes('pageModuleUrl')) + 1;
			expect(reports).toEqual([expect.stringContaining(`(line ${line})`)]);
		});
	});

	it('says nothing of a name in a comment', () => {
		expect(migrate('// pageModuleUrl and EcoPropsScript are gone\n')).toEqual({ output: null, reports: [] });
	});

	it('reads a .ts file as TypeScript without JSX', () => {
		const source = 'const url = <string>props.pageModuleUrl;\nconst id = <T>(value: T) => value;\n';

		expect(migrate(source, 'src/url.ts').reports).toEqual([expect.stringContaining('(line 1)')]);
	});

	it(
		'prints the <body> step after every run',
		() => {
			const dir = mkdtempSync(path.join(tmpdir(), 'codemod-react-html-'));
			try {
				mkdirSync(path.join(dir, 'src'));
				const file = path.join(dir, 'src', 'html.tsx');
				writeFileSync(file, templateOf('children, pageProps, pageModuleUrl'));
				const run = () =>
					spawnSync(process.execPath, [cli, 'migrate-react-html-template', '--silent'], {
						cwd: dir,
						encoding: 'utf-8',
					}).stdout;
				const outputs = [run(), run()];

				expect(readFileSync(file, 'utf-8')).not.toContain('EcoPropsScript');
				for (const output of outputs) {
					expect(output).toContain('render <body>{children}</body>');
					expect(output).toContain('return a fragment in place of <body>');
				}
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		},
		COMMAND_TIMEOUT_MS,
	);
});
