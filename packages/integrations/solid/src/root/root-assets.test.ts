import { createTestAppConfig } from '@ecopages/testing';
import { describe, expect, it } from 'vitest';
import { createRootAssets } from './root-assets.ts';

const bootstrap = (scriptId: string) => ({ importPath: scriptId, developmentImportPath: scriptId, scriptId });

describe('createRootAssets', () => {
	it.each([
		['roots of both kinds', [false, true], ['late', 'direct']],
		['roots that hydrate with the page', [false], ['late', 'direct']],
		['roots that wait', [true], ['late']],
	])('lists the late bootstrap first for %s', async (_, isLate, expected) => {
		const app = await createTestAppConfig({ rootDir: '/app' });

		const assets = await createRootAssets(
			app,
			isLate.map((late, index) => ({ file: `/app/src/island-${index}.tsx`, isLate: late })),
			{ direct: bootstrap('direct'), late: bootstrap('late') },
		);

		expect(assets.flatMap((asset) => ('importPath' in asset ? [asset.importPath] : []))).toEqual(expected);
	});
});
