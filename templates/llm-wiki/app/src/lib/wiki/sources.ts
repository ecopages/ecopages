import { readdir, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { isEnoent } from './is-enoent';

/** The names, without `.md`, of the raw sources directly in `sourcesDir`. A missing folder holds none. */
export async function listSourceNames(sourcesDir: string): Promise<string[]> {
	try {
		const entries = await readdir(sourcesDir, { withFileTypes: true });
		return entries
			.filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
			.map((entry) => basename(entry.name, '.md'));
	} catch (error) {
		if (isEnoent(error)) {
			return [];
		}
		throw error;
	}
}

export function readSource(sourcesDir: string, name: string): Promise<string> {
	return readFile(join(sourcesDir, `${name}.md`), 'utf8');
}
