import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findStalePeerRanges, type PeerRangeRegistry } from './peer-ranges.ts';

const roots: string[] = [];

function packagesTree(manifests: Record<string, object>): string {
	const root = mkdtempSync(path.join(tmpdir(), 'peer-ranges-'));
	roots.push(root);
	for (const [dir, manifest] of Object.entries(manifests)) {
		mkdirSync(path.join(root, dir), { recursive: true });
		writeFileSync(path.join(root, dir, 'package.json'), JSON.stringify(manifest));
	}
	return root;
}

/** Latest versions fixed per package; a range matches its own minor line only, as a pre-1.0 caret does. */
function registry(latest: Record<string, string>): PeerRangeRegistry {
	return {
		latest: (name) => latest[name]!,
		satisfies: (_name, range, version) =>
			version.startsWith(range.replace(/^\^/, '').split('.').slice(0, 2).join('.')),
	};
}

afterEach(() => {
	for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('findStalePeerRanges', () => {
	it('names a published package whose peer range excludes the latest Radiant release', () => {
		const root = packagesTree({
			jsx: { name: '@ecopages/ecopages-jsx', peerDependencies: { '@ecopages/jsx': '^0.17.0' } },
			core: { name: '@ecopages/core', peerDependencies: { '@ecopages/signals': '^0.18.0' } },
		});

		expect(
			findStalePeerRanges(root, registry({ '@ecopages/jsx': '0.18.1', '@ecopages/signals': '0.18.1' })),
		).toEqual([
			{ packageName: '@ecopages/ecopages-jsx', peerName: '@ecopages/jsx', range: '^0.17.0', latest: '0.18.1' },
		]);
	});

	it('skips private packages and other peers', () => {
		const root = packagesTree({
			testing: { name: '@ecopages/testing', private: true, peerDependencies: { '@ecopages/jsx': '^0.17.0' } },
			react: { name: '@ecopages/react', peerDependencies: { react: '^18' } },
		});

		expect(findStalePeerRanges(root, registry({ '@ecopages/jsx': '0.18.1' }))).toEqual([]);
	});
});
