import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { describe, expect, it, vi } from 'vitest';
import { namesGraphConfig } from '../config/resolve-eco-config-path.ts';
import { serverGraphAt, type ServerGraphLocation } from './server-graph.ts';

describe('serverGraphAt', () => {
	const graphDir = path.resolve('/deploy/app#1/dist/server');

	it('names the graph directory of its URL with forward slashes and no trailing separator', () => {
		const graph = serverGraphAt({ url: path.toFileUrl(`${graphDir}/`).href, cwd: '../..' });

		expect(graph).toEqual({
			dir: graphDir,
			cwd: path.resolve('/deploy/app#1'),
			sourceConfig: undefined,
			sourceConfigAliases: [],
		});
	});

	it('asks for a new build when the graph records no working directory, as one from an older core', () => {
		const location = { url: path.toFileUrl(`${graphDir}/`).href } as ServerGraphLocation;

		expect(() => serverGraphAt(location)).toThrow(
			`The server graph in ${graphDir} records no build working directory, so an older @ecopages/core built it. Run ecopages build again.`,
		);
	});

	it('resolves a source config path from the graph directory, a # in a folder name included', () => {
		const graph = serverGraphAt({
			url: path.toFileUrl(`${graphDir}/`).href,
			cwd: '../..',
			sourceConfig: '../../config#staging/site.config.ts',
		});

		expect(graph.sourceConfig).toBe(path.resolve('/deploy/app#1/config#staging/site.config.ts'));
	});

	it('keeps a source config that has no relative form, such as one on another Windows drive', () => {
		const sourceConfig = path.resolve('/elsewhere/eco.config.ts');

		expect(serverGraphAt({ url: path.toFileUrl(graphDir).href, cwd: '../..', sourceConfig }).sourceConfig).toBe(
			sourceConfig,
		);
	});
});

describe('namesGraphConfig', () => {
	const graph = serverGraphAt({
		url: path.toFileUrl(path.resolve('/deploy/app/dist/server')).href,
		cwd: '../..',
		sourceConfig: '../../config/eco.ts',
		sourceConfigAliases: ['../../src/eco.config.ts'],
	});

	it('names the graph config, its source config and every recorded path of it, reading no file', () => {
		const reads = (['exists', 'realpath', 'readFileSync'] as const).map((method) => vi.spyOn(fileSystem, method));
		expect(
			['dist/server/eco.config.mjs', 'config/eco.ts', 'src/eco.config.ts'].map((named) =>
				namesGraphConfig(named, graph),
			),
		).toEqual([true, true, true]);
		expect(reads.flatMap((spy) => spy.mock.calls)).toEqual([]);
	});

	it('compares a path no record names with the source config by real path', () => {
		expect(namesGraphConfig('eco.config.ts', graph)).toBe(false);
	});
});
