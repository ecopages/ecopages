import { describe, expect, it } from 'vitest';
import { docsBuildVersion, isDocsVersionId, parseVersionsManifest, toDocsVersionId } from './versions.ts';

describe('toDocsVersionId', () => {
	it.each([
		['0.12.3', '0.12'],
		['1.4.2', '1.4'],
		['v1.4.2-beta.1', '1.4'],
		['1.4', '1.4'],
	])('cuts %s to the minor %s per minor', (version, id) => {
		expect(toDocsVersionId(version, 'minor')).toBe(id);
	});

	it.each([
		['1.4.2', '1'],
		['0.12.3', '0'],
		['v2.0.0+build.5', '2'],
	])('cuts %s to the major %s per major', (version, id) => {
		expect(toDocsVersionId(version, 'major')).toBe(id);
	});

	it('cuts per minor by default and gives nothing for a version without a minor', () => {
		expect(toDocsVersionId('3.1.0')).toBe('3.1');
		expect(toDocsVersionId('3')).toBeUndefined();
		expect(toDocsVersionId('latest')).toBeUndefined();
	});
});

describe('isDocsVersionId', () => {
	it('accepts a minor or a major and nothing else', () => {
		expect(['0.12', '1', '10.0'].every(isDocsVersionId)).toBe(true);
		expect(['0.12.3', 'v1', 'latest', '', '1.'].some(isDocsVersionId)).toBe(false);
	});
});

describe('docsBuildVersion', () => {
	it('reads a basePath that ends in a version id as that snapshot of the site basePath before it', () => {
		expect(docsBuildVersion('/0.12')).toEqual({ kind: 'snapshot', id: '0.12', siteBasePath: '' });
		expect(docsBuildVersion('/repo/1')).toEqual({ kind: 'snapshot', id: '1', siteBasePath: '/repo' });
	});

	it('reads any other basePath as the current docs', () => {
		expect(docsBuildVersion('')).toEqual({ kind: 'current', siteBasePath: '' });
		expect(docsBuildVersion('/repo')).toEqual({ kind: 'current', siteBasePath: '/repo' });
	});
});

describe('parseVersionsManifest', () => {
	it('applies the defaults, ignores keys it does not know and reads an unknown status as supported', () => {
		expect(
			parseVersionsManifest([
				{ id: '0.12', current: true, deployedAt: '2026-12-01' },
				{ id: '0.11', label: '0.11 (LTS)', status: 'eol', hidden: true },
				{ id: '0.10', status: 'unmaintained' },
			]),
		).toEqual([
			{ id: '0.12', label: '0.12', current: true, status: 'supported', hidden: false },
			{ id: '0.11', label: '0.11 (LTS)', current: false, status: 'supported', hidden: true },
			{ id: '0.10', label: '0.10', current: false, status: 'unmaintained', hidden: false },
		]);
	});

	it.each([
		[{ versions: [] }, 'the manifest must be an array'],
		[['0.12'], '[0] must be an object'],
		[[{ id: '0.12.1' }], '[0].id must be a version id'],
		[[{ id: '0.12', current: 'yes' }], '[0].current must be a boolean'],
		[[{ id: '0.12', label: '' }], '[0].label must be a non-empty string'],
		[[{ id: '0.12', hidden: 'yes' }], '[0].hidden must be a boolean'],
		[[{ id: '0.12' }, { id: '0.12' }], '[1].id repeats the version "0.12"'],
		[
			[
				{ id: '0.12', current: true },
				{ id: '0.11', current: true },
			],
			'marks more than one version current',
		],
	])('rejects %j', (manifest, message) => {
		expect(() => parseVersionsManifest(manifest)).toThrow(message);
	});
});
