import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { RolldownBuildAdapter } from './rolldown-build-adapter.ts';

let workDir: string;

beforeEach(() => {
	workDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'rolldown-adapter-options-')));
});

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
	rmSync(workDir, { recursive: true, force: true });
});

/** Rolldown reports an option it does not know with `console.warn`, not `onLog`, and not at all when `ROLLUP_TEST` is set. */
test('the installed Rolldown accepts every option a build passes', async () => {
	vi.stubEnv('ROLLUP_TEST', undefined);
	const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
	const entry = path.join(workDir, 'entry.ts');
	writeFileSync(entry, 'export const answer = 42;\n');

	const result = await new RolldownBuildAdapter().build({
		environment: 'browser',
		entrypoints: [entry],
		outdir: path.join(workDir, 'dist'),
		target: 'browser',
		format: 'esm',
		root: workDir,
	});

	expect(result).toMatchObject({ success: true });
	expect(warn).not.toHaveBeenCalled();
});
