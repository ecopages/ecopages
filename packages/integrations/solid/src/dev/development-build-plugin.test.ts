import { path } from '@ecopages/file-system/path';
import { expect, it } from 'vitest';
import { findDevelopmentFiles } from './development-build-plugin.ts';

it('finds the development build of every Solid package the browser loads', () => {
	const files = findDevelopmentFiles(path.dirname(path.fromFileUrl(import.meta.url)));
	const packages = [...files].map(([built, developed]) => {
		const name = (file: string) => /node_modules\/((?:@solidjs\/)?[^/]+)\/(?!.*node_modules)/.exec(file)?.[1];
		expect(name(developed)).toBe(name(built));
		return name(built);
	});

	expect(new Set(packages)).toEqual(new Set(['solid-js', '@solidjs/web', '@solidjs/signals']));
	expect(files.size).toBe(4);
});
