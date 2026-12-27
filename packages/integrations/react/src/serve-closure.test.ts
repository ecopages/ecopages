import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import { expect, it } from 'vitest';

const sourceDir = path.dirname(path.fromFileUrl(import.meta.url));

/** Every module of this package that `entry` loads. */
function listLoadedModules(entry: string): string[] {
	const files = new Set([path.join(sourceDir, entry)]);
	for (const file of files) {
		const source = fileSystem.readFileSync(file).replace(/^\s*\*.*$|^(?:im|ex)port type [^;]*;/gm, '');
		for (const [, specifier] of source.matchAll(/(?:from|import)\s*\(?\s*'(\.[^']+)'/g)) {
			files.add(path.resolve(path.dirname(file), specifier!));
		}
	}
	return [...files].map((file) => path.relative(sourceDir, file));
}

it('loads nothing of server components in a start without them', () => {
	const inServer = (file: string) => file.startsWith('server/');

	expect(listLoadedModules('server/serve.ts').filter(inServer)).toContain('server/runtime/endpoint.ts');
	expect(listLoadedModules('serve.ts').length).toBeGreaterThan(10);
	expect(listLoadedModules('serve.ts').filter(inServer)).toEqual([]);
});
