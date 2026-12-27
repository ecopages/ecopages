import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { fileSystem } from '@ecopages/file-system';
import { getAssetDependencyKey } from './asset-dependency-keys.ts';
import type { FileStylesheetAsset, ProcessedAsset } from './assets.types.ts';
import { ProcessedAssetLedger } from './processed-asset-ledger.ts';
import { SourceKeys } from '../../utils/source-key.ts';

const ledgerAt = (rootDir: string, outputDir = path.join(rootDir, 'dist')) =>
	new ProcessedAssetLedger(new SourceKeys(rootDir), outputDir);

const buildRoot = path.resolve('/build/app');
const deployRoot = path.resolve('/srv/deploy/app');

function createDependency(rootDir: string): FileStylesheetAsset {
	return { kind: 'stylesheet', source: 'file', filepath: path.join(rootDir, 'src/pages/home.css') };
}

function createAsset(rootDir: string): ProcessedAsset {
	return {
		kind: 'stylesheet',
		filepath: path.join(rootDir, 'dist/client/assets/home-abc.css'),
		sourceKey: 'src/pages/home.css',
	};
}

describe('ProcessedAssetLedger', () => {
	it('restores the browser files of imports, and forgets them with the browser build', () => {
		const browserImport = { url: '/assets/panel.js', imports: ['/assets/shared.js'] };
		const built = ledgerAt(buildRoot);
		built.recordBrowserImport('src/a.tsx?import=./panel', browserImport);
		const deployed = ledgerAt(deployRoot);

		deployed.restore(JSON.parse(JSON.stringify(built.serialize())));

		expect(deployed.lookupBrowserImport('src/a.tsx?import=./panel')).toEqual(browserImport);
		built.clearBuildOutputs();
		expect(built.lookupBrowserImport('src/a.tsx?import=./panel')).toBeUndefined();
	});

	it('finds a recorded dependency after the app root moves', () => {
		const built = ledgerAt(buildRoot);
		built.record(createDependency(buildRoot), createAsset(buildRoot));

		const deployed = ledgerAt(deployRoot);
		deployed.restore(JSON.parse(JSON.stringify(built.serialize())));

		expect(deployed.lookup(createDependency(deployRoot))).toEqual(createAsset(deployRoot));
	});

	it('resolves a recorded output from the build output directory, not from the app root', () => {
		const built = ledgerAt(buildRoot);
		built.record(createDependency(buildRoot), createAsset(buildRoot));
		const release = path.resolve('/srv/releases/v1');

		const deployed = ledgerAt(path.resolve('/srv/releases'), release);
		deployed.restore(JSON.parse(JSON.stringify(built.serialize())));

		expect(built.serialize().entries[0]?.asset.filepath).toBe('client/assets/home-abc.css');
		expect(deployed.lookup(createDependency(path.resolve('/srv/releases')))?.filepath).toBe(
			path.join(release, 'client/assets/home-abc.css'),
		);
	});

	it('finds the output of a script from a linked package after the app moves to another depth', () => {
		const base = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-ledger-package-')));
		onTestFinished(() => rmSync(base, { recursive: true, force: true }));
		const packageDir = path.join(base, 'packages', 'ui');
		mkdirSync(packageDir, { recursive: true });
		writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ name: '@acme/ui', version: '1.0.0' }));
		const source = path.join(packageDir, 'src/island.script.ts');
		const builtRoot = path.join(base, 'apps', 'site');
		const movedRoot = path.join(base, 'deploy', 'a', 'b', 'site');
		const sourceKey = 'package:@acme/ui@1.0.0/src/island.script.ts';
		const built = ledgerAt(builtRoot);
		built.record(
			{ kind: 'script', source: 'file', filepath: source },
			{
				kind: 'script',
				filepath: path.join(builtRoot, 'dist/client/assets/island-abc.js'),
				sourceKey,
			},
		);

		const deployed = ledgerAt(movedRoot);
		deployed.restore(JSON.parse(JSON.stringify(built.serialize())));

		expect(deployed.lookupEntrySource(sourceKey)).toEqual({
			kind: 'script',
			filepath: path.join(movedRoot, 'dist/client/assets/island-abc.js'),
			sourceKey,
		});
		expect(deployed.lookup({ kind: 'script', source: 'file', sourceKey })?.sourceKey).toBe(sourceKey);
	});

	it('looks up a declaration named by its key, and an entry by its key, without reading the disk', () => {
		const sourceKey = 'package:@acme/ui@1.0.0/src/island.script.ts';
		const ledger = ledgerAt(deployRoot);
		ledger.restore({
			entries: [
				{
					key: getAssetDependencyKey(
						{ kind: 'script', source: 'file', sourceKey },
						new SourceKeys(buildRoot),
					),
					asset: { kind: 'script', srcUrl: '/assets/island.js', sourceKey },
				},
			],
		});
		const realpath = vi.spyOn(fileSystem, 'realpath');
		const exists = vi.spyOn(fileSystem, 'exists');
		onTestFinished(() => {
			vi.restoreAllMocks();
		});

		expect(ledger.lookup({ kind: 'script', source: 'file', sourceKey })?.srcUrl).toBe('/assets/island.js');
		expect(ledger.lookupEntrySource(sourceKey)?.srcUrl).toBe('/assets/island.js');
		expect(realpath).not.toHaveBeenCalled();
		expect(exists).not.toHaveBeenCalled();
	});

	it('returns the packaged Dependencies the build recorded after the app root moves, and forgets them on a retry', () => {
		const built = ledgerAt(buildRoot);
		built.recordPackaged('ecopages-jsx:0123456789abcdef', [createAsset(buildRoot)]);

		const deployed = ledgerAt(deployRoot);
		deployed.restore(JSON.parse(JSON.stringify(built.serialize())));
		built.clearBuildOutputs();

		expect(deployed.lookupPackaged('ecopages-jsx:0123456789abcdef')).toEqual([createAsset(deployRoot)]);
		expect(deployed.lookupPackaged('ecopages-jsx:fedcba9876543210')).toBeUndefined();
		expect(built.serialize()).not.toHaveProperty('packagedDependencies');
	});

	it('does not find a dependency that was not recorded', () => {
		const ledger = ledgerAt(buildRoot);
		ledger.restore({ entries: [] });

		expect(ledger.lookup(createDependency(buildRoot))).toBeUndefined();
	});

	it('stays open after a restore until it is sealed', () => {
		const ledger = ledgerAt(buildRoot);
		ledger.restore({ entries: [] });
		expect(ledger.isSealed).toBe(false);

		ledger.seal();
		expect(ledger.isSealed).toBe(true);
	});

	it('records an inline asset without the file it never writes', () => {
		const ledger = ledgerAt(buildRoot);
		const inlineScript = { kind: 'script', source: 'content', content: 'go()', inline: true } as const;
		ledger.record(inlineScript, {
			kind: 'script',
			inline: true,
			content: 'go()',
			filepath: path.join(buildRoot, 'dist/client/assets/scripts/go.js'),
		});

		expect(ledger.lookup(inlineScript)).toMatchObject({ inline: true, content: 'go()', filepath: undefined });
	});

	it('records no path of the build machine', () => {
		const ledger = ledgerAt(buildRoot);
		ledger.record(createDependency(buildRoot), createAsset(buildRoot));

		expect(JSON.stringify(ledger.serialize())).not.toContain(buildRoot);
	});

	it('finds the output recorded for a source file whatever declared it, after the app root moves', () => {
		const built = ledgerAt(buildRoot);
		const entry = (rootDir: string, groupId: string) =>
			({
				kind: 'script',
				source: 'file',
				filepath: path.join(rootDir, 'src/components/counter.tsx'),
				groupedBundle: { id: groupId, entryName: 'counter' },
			}) as const;
		const output = (rootDir: string): ProcessedAsset => ({
			kind: 'script',
			filepath: path.join(rootDir, 'dist/client/assets/counter-1a2b.js'),
			sourceKey: 'src/components/counter.tsx',
			srcUrl: '/assets/counter-1a2b.js',
		});
		built.record(entry(buildRoot, 'a'), output(buildRoot));
		built.record(entry(buildRoot, 'b'), output(buildRoot));

		const deployed = ledgerAt(deployRoot);
		deployed.restore(JSON.parse(JSON.stringify(built.serialize())));

		expect(deployed.lookupEntrySource('src/components/counter.tsx')?.srcUrl).toBe('/assets/counter-1a2b.js');
		expect(deployed.lookupEntrySource('src/components/other.tsx')).toBeUndefined();
	});
});
