import { path } from '@ecopages/file-system/path';
import { describe, expect, it } from 'vitest';
import { serverGraphAt } from './server-graph.ts';

describe('serverGraphAt', () => {
	const graphDir = path.resolve('/deploy/app#1/dist/server');

	it('names the graph directory of its URL with forward slashes and no trailing separator', () => {
		const graph = serverGraphAt({ url: path.toFileUrl(`${graphDir}/`).href });

		expect(graph).toEqual({ dir: graphDir, sourceConfig: undefined });
	});

	it('resolves a source config path from the graph directory, a # in a folder name included', () => {
		const graph = serverGraphAt({
			url: path.toFileUrl(`${graphDir}/`).href,
			sourceConfig: '../../config#staging/site.config.ts',
		});

		expect(graph.sourceConfig).toBe(path.resolve('/deploy/app#1/config#staging/site.config.ts'));
	});

	it('keeps a source config that has no relative form, such as one on another Windows drive', () => {
		const sourceConfig = path.resolve('/elsewhere/eco.config.ts');

		expect(serverGraphAt({ url: path.toFileUrl(graphDir).href, sourceConfig }).sourceConfig).toBe(sourceConfig);
	});
});
