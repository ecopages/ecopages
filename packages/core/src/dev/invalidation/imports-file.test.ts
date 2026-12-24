import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { describe, expect, it, onTestFinished } from 'vitest';
import { importsFile } from './imports-file.ts';

/** Writes `files` by name and returns whether `from` reaches `label.ts` in them. */
function reachesLabel(files: Record<string, string>, from = 'box.tsx'): boolean {
	const projectRoot = realpathSync(mkdtempSync(path.join(tmpdir(), 'eco-imports-file-')));
	onTestFinished(() => rmSync(projectRoot, { recursive: true, force: true }));
	for (const [name, source] of Object.entries({ 'label.ts': "export const LABEL = 'Votes';", ...files })) {
		const file = path.join(projectRoot, name);
		mkdirSync(path.dirname(file), { recursive: true });
		writeFileSync(file, source);
	}
	return importsFile(path.join(projectRoot, from), path.join(projectRoot, 'label.ts'), {
		projectRoot,
		isTemplate: (file) => file.endsWith('.mdx'),
	});
}

describe('importsFile', () => {
	it.each([
		['a static import', "import { LABEL } from './label';"],
		['a re-export', "export { LABEL } from './label';"],
		['a dynamic import', "export const load = () => import('./label');"],
	])('follows %s', (_name, source) => {
		expect(reachesLabel({ 'box.tsx': source })).toBe(true);
	});

	it('follows an alias of the tsconfig', () => {
		const tsconfig = JSON.stringify({ compilerOptions: { paths: { '@/*': ['./*'] } } });

		expect(reachesLabel({ 'tsconfig.json': tsconfig, 'box.tsx': "import { LABEL } from '@/label';" })).toBe(true);
	});

	it('ends in a cycle, with or without the file behind it', () => {
		const other = "import './box';";

		expect(reachesLabel({ 'box.tsx': "import './other';", 'other.ts': other })).toBe(false);
		expect(reachesLabel({ 'box.tsx': "import './other';", 'other.ts': `${other} import './label';` })).toBe(true);
	});

	it('answers yes for a source it cannot read as a script', () => {
		expect(reachesLabel({ 'box.tsx': "import Text from './text.mdx';", 'text.mdx': '# Text' })).toBe(true);
		expect(reachesLabel({ 'text.mdx': '# Text' }, 'text.mdx')).toBe(true);
		expect(reachesLabel({ 'box.tsx': 'export const Box = () => <p' })).toBe(true);
	});

	it('ends at a stylesheet and at a file that is gone', () => {
		expect(reachesLabel({ 'box.tsx': "import './box.css'; import './gone';", 'box.css': 'p {}' })).toBe(false);
	});
});
