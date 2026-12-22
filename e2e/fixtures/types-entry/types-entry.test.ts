import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { DeclaringProcessor } from '../../../packages/core/src/__fixtures__/stylesheets/declaring-processor.ts';
import { setupAppRuntimePlugins } from '../../../packages/core/src/build/build-adapter.ts';
import { finalizeEcoPagesConfig } from '../../../packages/core/src/config/assembly/finalize-config.ts';
import { ecopagesJsxPlugin } from '../../../packages/integrations/ecopages-jsx/src/ecopages-jsx.plugin.ts';
import { reactPlugin } from '../../../packages/integrations/react/src/plugin/react.plugin.ts';
import { contentProcessorPlugin } from '../../../packages/processors/content-processor/src/plugin.ts';
import { imageProcessorPlugin } from '../../../packages/processors/image-processor/src/plugin.ts';

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

/** The packages the app installs. */
const INSTALLED = {
	'@ecopages/core': 'packages/core',
	'@ecopages/ecopages-jsx': 'packages/integrations/ecopages-jsx',
	'@ecopages/content-processor': 'packages/processors/content-processor',
	'@ecopages/image-processor': 'packages/processors/image-processor',
	'@types/node': 'node_modules/@types/node',
	'@types/react': 'packages/integrations/react/node_modules/@types/react',
};

/** Accepts any frontmatter: this test checks the types of the entries, not their validation. */
const schema = {
	'~standard': {
		version: 1 as const,
		vendor: 'types-entry-test',
		validate: (value: unknown) => ({ value: value as Record<string, unknown> }),
	},
};

let rootDir: string;

function write(file: string, contents: string): void {
	const target = path.join(rootDir, file);
	mkdirSync(path.dirname(target), { recursive: true });
	writeFileSync(target, contents);
}

/** The errors `tsc` reports in the app's own files. */
function typeErrors(): string[] {
	const tsc = path.join(repoRoot, 'node_modules/typescript/bin/tsc');
	const { stdout } = spawnSync(process.execPath, [tsc, '-p', rootDir, '--pretty', 'false'], {
		cwd: rootDir,
		encoding: 'utf8',
	});
	return stdout.split('\n').filter((line) => line.includes('error TS'));
}

beforeAll(async () => {
	rootDir = realpathSync(mkdtempSync(path.join(tmpdir(), 'types-entry-app-')));
	for (const [name, source] of Object.entries(INSTALLED)) {
		const link = path.join(rootDir, 'node_modules', name);
		mkdirSync(path.dirname(link), { recursive: true });
		symlinkSync(path.join(repoRoot, source), link, 'junction');
	}
	write(
		'tsconfig.json',
		JSON.stringify({
			compilerOptions: {
				module: 'ESNext',
				moduleResolution: 'bundler',
				target: 'ES2024',
				strict: true,
				skipLibCheck: true,
				noEmit: true,
				allowImportingTsExtensions: true,
				types: ['node'],
			},
			include: ['.eco/types.d.ts', '**/*'],
		}),
	);
	write('src/content/docs/intro.mdx', '---\ntitle: Intro\n---\n# Intro\n');
	write('src/content/notes/first.mdx', '---\nrank: 1\n---\n# First\n');
	write('src/content/schema.ts', 'export type Doc = { title: string };\n');
	write("schemas/editor's-note.ts", 'export type Note = { rank: number };\n');
	write('src/a.css', '');
	write('src/a.module.css', '');
	write('src/a.scss', '');
	write('src/a.module.scss', '');
	write('src/a.mdx', '# A\n');
	write("src/a.author's.mdx", '# A\n');
	mkdirSync(path.join(rootDir, 'src/images'), { recursive: true });
	copyFileSync(
		path.join(repoRoot, 'templates/react/src/public/favicon/apple-touch-icon.png'),
		path.join(rootDir, 'src/images/hero.png'),
	);
	const appConfig = await finalizeEcoPagesConfig({
		rootDir,
		integrations: [
			ecopagesJsxPlugin({ mdx: {} }),
			reactPlugin({ extensions: ['.react.tsx'], mdx: { extensions: [".author's.mdx"] } }),
		],
		processors: [
			new DeclaringProcessor(),
			imageProcessorPlugin({
				options: {
					sourceDir: path.join(rootDir, 'src/images'),
					outputDir: path.join(rootDir, 'dist/client/images'),
				},
			}),
			contentProcessorPlugin({
				options: {
					collections: {
						docs: { schema, contentDir: 'content/docs', entryType: './src/content/schema#Doc' },
						notes: { schema, contentDir: 'content/notes', entryType: "./schemas/editor's-note#Note" },
					},
				},
			}),
		],
	});
	await setupAppRuntimePlugins({ appConfig });
});

afterAll(() => rmSync(rootDir, { recursive: true, force: true }));

it('types an app that includes only the types entry, with automatic @types loading off', { timeout: 30_000 }, () => {
	write(
		'src/right.ts',
		`import './a.css';
import css from './a.css';
import classes from './a.module.css';
import scss from './a.scss';
import scssClasses from './a.module.scss';
import type { EcoComponent } from '@ecopages/core';
import type { ComponentType } from 'react';
import Mdx from './a.mdx';
import ReactMdx from "./a.author's.mdx";
import { heroPng } from 'ecopages:images';
import { entries as docs } from 'ecopages:content/docs';
import { entries as notes } from 'ecopages:content/notes';
import { getComponent } from 'ecopages:content/docs/server';
export const text: string[] = [css, classes.card, scss, scssClasses.card, docs[0].title, import.meta.env.MODE];
export const numbers: number[] = [heroPng.attributes.width, notes[0].rank];
export const component: EcoComponent<Record<string, unknown>> = Mdx;
export const reactComponent: ComponentType<Record<string, unknown>> = ReactMdx;
export { getComponent };
`,
	);
	write(
		'src/wrong.ts',
		`import ReactMdx from "./a.author's.mdx";
import styles from './a.scss';
import { missingPng } from 'ecopages:images';
import { entries as docs } from 'ecopages:content/docs';
import { entries as notes } from 'ecopages:content/notes';
export const title: number = docs[0].title;
export const rank: string = notes[0].rank;
export const mdx: import('@ecopages/core').EcoComponent = ReactMdx;
export const scss: number = styles;
export { missingPng };
`,
	);

	expect(typeErrors()).toEqual([
		expect.stringMatching(/^src\/wrong\.ts\(3,\d+\): error TS2305: .*'missingPng'/u),
		...[6, 7, 8, 9].map((line) =>
			expect.stringMatching(new RegExp(`^src/wrong\\.ts\\(${line},14\\): error TS2322`, 'u')),
		),
	]);
});
