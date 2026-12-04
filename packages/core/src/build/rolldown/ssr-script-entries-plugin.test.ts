import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { rolldown } from 'rolldown';
import { afterEach, describe, expect, it } from 'vitest';
import { path } from '@ecopages/file-system/path';
import { createSsrScriptEntriesPlugin } from './ssr-script-entries-plugin.ts';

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
});
