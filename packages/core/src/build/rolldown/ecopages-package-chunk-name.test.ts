import { path } from '@ecopages/file-system/path';
import { expect, test } from 'vitest';
import { REPO_ROOT } from '../browser-runtime-modules.test-support.ts';
import { getEcopagesPackageChunkName } from './rolldown-adapter-helpers.ts';

test.each([
	['packages/core/src/client.ts?query', 'vendor-ecopages-core'],
	['packages/browser-router/src/client/index.ts', 'vendor-ecopages-browser-router'],
	['packages/core/src/client.tsx', null],
	['packages/__internals/testing/src/index.ts', null],
	['packages/core/package.json?fake.ts', null],
])('names the published Ecopages package chunk for %s', (file, name) => {
	expect(getEcopagesPackageChunkName(path.toNative(path.join(REPO_ROOT, file)))).toBe(name);
});

test('leaves virtual modules to default chunking', () => {
	expect(getEcopagesPackageChunkName('\0virtual.ts')).toBeNull();
});
