import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { rolldown } from 'rolldown';
import { afterEach, describe, expect, it } from 'vitest';
import { path } from '@ecopages/file-system/path';
import { createSsrScriptEntriesPlugin, ssrScriptEntryFile } from './ssr-script-entries-plugin.ts';

describe('createSsrScriptEntriesPlugin', () => {
	let root: string;

	afterEach(() => {
		rmSync(root, { recursive: true, force: true });
	});

	function write(relative: string, content: string): string {
		const file = path.join(root, relative);
		mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(file, content);
		return file;
	}

	it('emits each ssr: true script a declaration lists, except one the graph reports as emitted', async () => {
		root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'ssr-script-entries-'))));
		const fresh = write('components/fresh.script.ts', 'export const fresh = 1;\n');
		const emitted = write('components/emitted.script.ts', 'export const emitted = 1;\n');
		const page = write(
			'components/card.ts',
			"export const card = { dependencies: { scripts: [{ src: './fresh.script.ts', ssr: true }, { src: './emitted.script.ts', ssr: true }] } };\n",
		);
		const entries: string[] = [];

		const bundle = await rolldown({
			input: { card: page },
			cwd: root,
			plugins: [
				createSsrScriptEntriesPlugin(
					root,
					(script) => entries.push(script),
					(script) => script === emitted,
				),
			],
		});
		const { output } = await bundle.generate({ format: 'esm', preserveModules: true });
		await bundle.close();

		expect(new Set(entries)).toEqual(new Set([fresh]));
		const facades = output.flatMap((chunk) =>
			chunk.type === 'chunk' && chunk.facadeModuleId ? [chunk.facadeModuleId] : [],
		);
		expect(facades.map((id) => path.fromNative(id))).toContain(fresh);
		expect(facades.map((id) => path.fromNative(id))).not.toContain(emitted);
	});

	/** An app whose `components/card.ts` declares `scripts` and whose installed package `@acme/ui` exports `./elements`. */
	function appWithPackage(scripts: string): { page: string; elements: string } {
		root = path.fromNative(realpathSync(mkdtempSync(path.join(tmpdir(), 'ssr-script-entries-'))));
		write(
			'node_modules/@acme/ui/package.json',
			JSON.stringify({ name: '@acme/ui', version: '1.0.0', exports: { './elements': './lib/elements.js' } }),
		);
		const elements = write('node_modules/@acme/ui/lib/elements.js', 'export const elements = 1;\n');
		const page = write('components/card.ts', `export const card = { dependencies: { scripts: ${scripts} } };\n`);
		return { page, elements: path.fromNative(realpathSync(elements)) };
	}

	it('emits an entry that imports an ssr: true package specifier, reporting the file it resolves to', async () => {
		const { page, elements } = appWithPackage("[{ src: '@acme/ui/elements', ssr: true }]");
		const entries: string[] = [];

		const bundle = await rolldown({
			input: { card: page },
			cwd: root,
			external: [/^@acme\//u],
			plugins: [createSsrScriptEntriesPlugin(root, (script) => entries.push(script))],
		});
		const { output } = await bundle.generate({ format: 'esm', preserveModules: true });
		await bundle.close();

		expect(new Set(entries)).toEqual(new Set([elements]));
		const ssrEntries = output.filter(
			(chunk) => chunk.type === 'chunk' && ssrScriptEntryFile(chunk.facadeModuleId ?? '') !== undefined,
		);
		expect(ssrEntries).toHaveLength(1);
		const [entry] = ssrEntries;
		expect(entry?.type === 'chunk' && ssrScriptEntryFile(entry.facadeModuleId ?? '')).toBe(elements);
		expect(entry?.type === 'chunk' && entry.code).toContain('@acme/ui/elements');
		expect(output.some((chunk) => chunk.type === 'chunk' && chunk.code.includes('const elements = 1'))).toBe(false);
	});

	it('fails the build for an ssr: true specifier no package provides, naming it and the declaring file', async () => {
		const { page } = appWithPackage("[{ src: '@acme/ui/missing', ssr: true }]");

		const bundle = await rolldown({
			input: { card: page },
			cwd: root,
			plugins: [createSsrScriptEntriesPlugin(root)],
		});

		await expect(bundle.generate({ format: 'esm' })).rejects.toThrow(/components\/card\.ts.*@acme\/ui\/missing/s);
		await bundle.close();
	});

	it('leaves a package specifier without ssr: true alone', async () => {
		const { page } = appWithPackage("['@acme/ui/missing']");
		const reported: string[] = [];

		const bundle = await rolldown({
			input: { card: page },
			cwd: root,
			plugins: [createSsrScriptEntriesPlugin(root, (script) => reported.push(script))],
		});
		await bundle.generate({ format: 'esm' });
		await bundle.close();

		expect(reported).toEqual([]);
	});
	it('leaves { src, ssr: true } objects outside dependencies.scripts alone, specifiers included', async () => {
		const { page } = appWithPackage('[]');
		write(
			'components/card.ts',
			[
				"export const video = { src: 'demo.mp4', ssr: true };",
				"export const player = { scripts: [{ src: 'demo.mp4', ssr: true }] };",
				"export const widget = { src: '@acme/ui/elements', ssr: true };",
				'export const card = { dependencies: { scripts: [] } };',
				'',
			].join('\n'),
		);
		const reported: string[] = [];

		const bundle = await rolldown({
			input: { card: page },
			cwd: root,
			plugins: [createSsrScriptEntriesPlugin(root, (script) => reported.push(script))],
		});
		await bundle.generate({ format: 'esm' });
		await bundle.close();

		expect(reported).toEqual([]);
	});
	it.each([
		[
			'a module constant',
			"const registration = { src: '@acme/ui/elements', ssr: true } as const;\nexport const card = { dependencies: { scripts: [registration] } };\n",
		],
		[
			'a satisfies clause',
			"export const card = { dependencies: { scripts: [{ src: '@acme/ui/elements', ssr: true }] } satisfies object };\n",
		],
	])('emits an ssr: true specifier listed through %s', async (_case, source) => {
		const { page, elements } = appWithPackage('[]');
		write('components/card.ts', source);
		const reported: string[] = [];

		const bundle = await rolldown({
			input: { card: page },
			cwd: root,
			external: [/^@acme\//u],
			plugins: [createSsrScriptEntriesPlugin(root, (script) => reported.push(script))],
		});
		await bundle.generate({ format: 'esm' });
		await bundle.close();

		expect(reported).toEqual([elements]);
	});

	it('leaves a computed key named dependencies alone', async () => {
		const { page } = appWithPackage('[]');
		write(
			'components/card.ts',
			"const dependencies = 'media';\nexport const player = { [dependencies]: { scripts: [{ src: 'demo.mp4', ssr: true }] } };\n",
		);
		const bundle = await rolldown({
			input: { card: page },
			cwd: root,
			plugins: [createSsrScriptEntriesPlugin(root)],
		});

		await expect(bundle.generate({ format: 'esm' })).resolves.toBeDefined();
		await bundle.close();
	});
});
