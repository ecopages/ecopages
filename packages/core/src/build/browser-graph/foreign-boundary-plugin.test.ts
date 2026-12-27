import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { EcoBuildPlugin } from '../contracts/build-types.ts';
import { assertBuildSucceeded } from '../build-log.ts';
import { RolldownBuildAdapter } from '../rolldown/rolldown-build-adapter.ts';
import { createForeignBoundaryPlugin } from './foreign-boundary-plugin.ts';
import { createForeignModuleReader } from './foreign-module.ts';

/** Two Integrations that hydrate, each the owner of its extension, in one app. */
const INTEGRATIONS = [
	{ name: '@acme/ui', extension: '.acme.tsx' },
	{ name: 'zest', extension: '.zest.tsx' },
];

const integrationOf = (filePath: string) => INTEGRATIONS.find(({ extension }) => filePath.endsWith(extension))?.name;

let root: string;

const write = (file: string, lines: string[]) => writeFileSync(path.join(root, file), lines.join('\n'));

/** What an Integration that knows its modules by their extension registers: any other module may be shared. */
function foreignBoundaryPluginOf(integration: string): EcoBuildPlugin {
	const owns = (filePath: string) => integrationOf(filePath) === integration;
	return createForeignBoundaryPlugin({
		boundary: { integration, module: `${integration}/foreign-boundary` },
		projectRoot: root,
		isForeignFile: (filePath) => integrationOf(filePath) !== undefined && !owns(filePath),
		foreignModuleOf: createForeignModuleReader({ rootDir: root, integrationOf }),
		graphOf: () => ({ owns, shares: (filePath) => !owns(filePath) }),
	});
}

/** Builds every file of `entries` in one browser build and answers the code each entry loads, chunks included. */
async function buildEntries(entries: string[]): Promise<Record<string, string>> {
	const result = await new RolldownBuildAdapter().build({
		environment: 'browser',
		entrypoints: Object.fromEntries(entries.map((file) => [file.split('.')[0]!, path.join(root, file)])),
		outdir: path.join(root, 'dist'),
		root,
		target: 'browser',
		format: 'esm',
		external: ['@ecopages/core', ...INTEGRATIONS.map(({ name }) => `${name}/foreign-boundary`)],
		plugins: INTEGRATIONS.map(({ name }) => foreignBoundaryPluginOf(name)),
	});
	assertBuildSucceeded(result, 'Build failed');
	const read = (file: string): string => {
		const code = readFileSync(file, 'utf8');
		const chunks = [...code.matchAll(/from\s*"(\.\/[^"]+)"/g)].map(([, chunk]) =>
			read(path.join(path.dirname(file), chunk!)),
		);
		return [code, ...chunks].join('\n');
	};
	return Object.fromEntries(
		entries.map((file) => [file, read(result.entryOutputs[path.join(root, file)]!)] as const),
	);
}

beforeEach(() => {
	root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-foreign-boundary-plugin-'))));
	mkdirSync(path.join(root, 'dist'));
	const component = (text: string) => [
		"import { eco } from '@ecopages/core';",
		`export const Card = eco.component({ render: () => '${text}' });`,
	];
	write('card.acme.tsx', component('acme card'));
	write('card.zest.tsx', component('zest card'));
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

describe('createForeignBoundaryPlugin', () => {
	it('gives each Integration of a build its own boundary of a Component the other owns', async () => {
		write('page.acme.tsx', ["import { Card } from './card.zest.tsx';", 'export default () => Card;']);
		write('island.zest.tsx', ["import { Card } from './card.acme.tsx';", 'export default () => Card;']);

		const built = await buildEntries(['page.acme.tsx', 'island.zest.tsx']);

		expect(built['page.acme.tsx']).toContain('@acme/ui/foreign-boundary');
		expect(built['page.acme.tsx']).toMatch(/"?file"?:\s*"card\.zest\.tsx"/);
		expect(built['page.acme.tsx']).not.toContain('zest card');
		expect(built['island.zest.tsx']).toContain('zest/foreign-boundary');
		expect(built['island.zest.tsx']).toMatch(/"?file"?:\s*"card\.acme\.tsx"/);
		expect(built['island.zest.tsx']).not.toContain('acme card');
	});

	it.each(['cards.ts', 'cards.mts'])(
		'compiles the barrel %s both Integrations import once for each',
		async (barrel) => {
			write(barrel, [
				'export type Size = "small" | "large";',
				"export { Card as AcmeCard } from './card.acme.tsx';",
				"export { Card as ZestCard } from './card.zest.tsx';",
			]);
			const source = [
				`import { AcmeCard, ZestCard } from './${barrel}';`,
				'export default () => [AcmeCard, ZestCard];',
			];
			write('page.acme.tsx', source);
			write('island.zest.tsx', source);

			const built = await buildEntries(['page.acme.tsx', 'island.zest.tsx']);

			expect(built['page.acme.tsx']).toContain('acme card');
			expect(built['page.acme.tsx']).not.toContain('zest card');
			expect(built['island.zest.tsx']).toContain('zest card');
			expect(built['island.zest.tsx']).not.toContain('acme card');
		},
	);

	it('reads a shared module as often for many modules that import it as for one', async () => {
		write('format.ts', ['export const format = (text: string) => text.trim();']);
		const pages = ['one.acme.tsx', 'two.acme.tsx', 'three.acme.tsx'];
		for (const page of pages) {
			write(page, ["import { format } from './format.ts';", "export default () => format('a');"]);
		}
		const read = vi.spyOn(fileSystem, 'readFileSync');
		onTestFinished(() => read.mockRestore());
		const countReads = async (entries: string[]) => {
			read.mockClear();
			await buildEntries(entries);
			return read.mock.calls.filter(([file]) => file === path.join(root, 'format.ts')).length;
		};

		const forOne = await countReads(['one.acme.tsx']);

		expect(forOne).toBeGreaterThan(0);
		expect(await countReads(pages)).toBe(forOne);
	});

	it('leaves a module of no Integration as it is in the graph of a plain script', async () => {
		write('cards.ts', ["export { Card } from './card.zest.tsx';"]);
		write('script.ts', ["import { Card } from './cards.ts';", 'console.log(Card);']);

		const built = await buildEntries(['script.ts']);

		expect(built['script.ts']).toContain('zest card');
		expect(built['script.ts']).not.toContain('foreign-boundary');
	});
});
