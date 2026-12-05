import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it, onTestFinished } from 'vitest';
import type { FileStylesheetAsset, ProcessedAsset } from './assets.types.ts';
import { ProcessedAssetLedger } from './processed-asset-ledger.ts';

const buildRoot = path.resolve('/build/app');
const deployRoot = path.resolve('/srv/deploy/app');

function createDependency(rootDir: string): FileStylesheetAsset {
	return { kind: 'stylesheet', source: 'file', filepath: path.join(rootDir, 'src/pages/home.css') };
}

function createAsset(rootDir: string): ProcessedAsset {
	return {
		kind: 'stylesheet',
		filepath: path.join(rootDir, 'dist/client/assets/home-abc.css'),
		sourceFilepath: path.join(rootDir, 'src/pages/home.css'),
	};
}

describe('ProcessedAssetLedger', () => {
	it('finds a recorded dependency after the app root moves', () => {
		const built = new ProcessedAssetLedger(buildRoot);
		built.record(createDependency(buildRoot), createAsset(buildRoot));

		const deployed = new ProcessedAssetLedger(deployRoot);
		deployed.restore(JSON.parse(JSON.stringify(built.serialize())));

		expect(deployed.lookup(createDependency(deployRoot))).toEqual(createAsset(deployRoot));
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
		const built = new ProcessedAssetLedger(builtRoot);
		built.record(
			{ kind: 'script', source: 'file', filepath: source },
			{
				kind: 'script',
				filepath: path.join(builtRoot, 'dist/client/assets/island-abc.js'),
				sourceFilepath: source,
			},
		);

		const deployed = new ProcessedAssetLedger(movedRoot);
		deployed.restore(JSON.parse(JSON.stringify(built.serialize())));

		expect(deployed.lookupEntrySource(source)).toEqual({
			kind: 'script',
			filepath: path.join(movedRoot, 'dist/client/assets/island-abc.js'),
			sourceFilepath: path.join(movedRoot, 'node_modules/@acme/ui/src/island.script.ts'),
		});
	});

	it('does not find a dependency that was not recorded', () => {
		const ledger = new ProcessedAssetLedger(buildRoot);
		ledger.restore({ entries: [] });

		expect(ledger.lookup(createDependency(buildRoot))).toBeUndefined();
	});

	it('stays open after a restore until it is sealed', () => {
		const ledger = new ProcessedAssetLedger(buildRoot);
		ledger.restore({ entries: [] });
		expect(ledger.isSealed).toBe(false);

		ledger.seal();
		expect(ledger.isSealed).toBe(true);
	});

	it('records an inline asset without the file it never writes', () => {
		const ledger = new ProcessedAssetLedger(buildRoot);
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
		const ledger = new ProcessedAssetLedger(buildRoot);
		ledger.record(createDependency(buildRoot), createAsset(buildRoot));

		expect(JSON.stringify(ledger.serialize())).not.toContain(buildRoot);
	});

	it('finds the output recorded for a source file whatever declared it, after the app root moves', () => {
		const built = new ProcessedAssetLedger(buildRoot);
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
			sourceFilepath: path.join(rootDir, 'src/components/counter.tsx'),
			srcUrl: '/assets/counter-1a2b.js',
		});
		built.record(entry(buildRoot, 'a'), output(buildRoot));
		built.record(entry(buildRoot, 'b'), output(buildRoot));

		const deployed = new ProcessedAssetLedger(deployRoot);
		deployed.restore(JSON.parse(JSON.stringify(built.serialize())));

		expect(deployed.lookupEntrySource(path.join(deployRoot, 'src/components/counter.tsx'))?.srcUrl).toBe(
			'/assets/counter-1a2b.js',
		);
		expect(deployed.lookupEntrySource(path.join(deployRoot, 'src/components/other.tsx'))).toBeUndefined();
	});
});
