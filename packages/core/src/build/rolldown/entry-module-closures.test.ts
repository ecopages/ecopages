import { describe, expect, it } from 'vitest';
import { resolveBuildEntryPath } from '../build-graph.ts';
import { normalizeClosureModuleId } from './entry-module-closures.ts';

describe('normalizeClosureModuleId', () => {
	it('keeps the URL of an external import as it was written when paths resolve against a drive', () => {
		expect(
			normalizeClosureModuleId('/assets/vendors/ecopages-core-client.1a2b3c4d.js?g=token', {
				known: true,
				root: 'C:/app',
				windows: true,
			}),
		).toBe('/assets/vendors/ecopages-core-client.1a2b3c4d.js?g=token');
	});

	it('resolves an absolute file path against the root', () => {
		expect(normalizeClosureModuleId('/app/src/a.ts', { known: true, root: '/app', windows: false })).toBe(
			resolveBuildEntryPath('/app/src/a.ts', '/app'),
		);
	});

	it('lists a module whose id has a query under its file', () => {
		expect(normalizeClosureModuleId('/app/src/notes.mdx?raw', { known: true, root: '/app', windows: false })).toBe(
			resolveBuildEntryPath('/app/src/notes.mdx', '/app'),
		);
	});

	it('keeps a virtual id and an id without module info as they are', () => {
		expect(normalizeClosureModuleId('\0virtual', { known: true, root: '/app', windows: false })).toBe('\0virtual');
		expect(normalizeClosureModuleId('react', { known: false, root: '/app', windows: false })).toBe('react');
	});
});
