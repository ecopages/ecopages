import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test, vi } from 'vitest';
import { compareWikiEntries, type WikiContentEntry } from '../../content/wiki';
import { ingestVault, resolveSourcesDir, resolveVaultDir } from './ingest.ts';

const roots: string[] = [];

afterEach(async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function tempRoot(): Promise<string> {
	const root = await mkdtemp(path.join(tmpdir(), 'llm-wiki-ingest-'));
	roots.push(root);
	return root;
}

test('the vault folders lie next to the app folder, whatever module resolves them', () => {
	const appRoot = path.join(tmpdir(), 'my-wiki/app');

	expect(resolveVaultDir(appRoot)).toBe(path.join(tmpdir(), 'my-wiki/wiki'));
	expect(resolveSourcesDir(appRoot)).toBe(path.join(tmpdir(), 'my-wiki/sources'));
});

test('WIKI_DIR and SOURCES_DIR name other folders', async () => {
	vi.stubEnv('WIKI_DIR', '/vault/wiki');
	vi.stubEnv('SOURCES_DIR', '/vault/sources');
	vi.resetModules();
	const configured = await import('./ingest.ts');
	vi.unstubAllEnvs();

	expect(configured.resolveVaultDir('/my-wiki/app')).toBe('/vault/wiki');
	expect(configured.resolveSourcesDir('/my-wiki/app')).toBe('/vault/sources');
});

const demoPage = `---
title: Demo
summary: example page
updated: 2026-09-13
---

# Demo
`;

test('ingest overwrites pages, and deletes only the pages whose vault page is gone', async () => {
	const root = await tempRoot();
	const appRoot = path.join(root, 'app');
	const sourceDir = path.join(root, 'wiki');
	const outputDir = path.join(appRoot, 'src/content/wiki');
	const foreignFiles = ['note.mdx', 'old/note.txt', 'old/deeper/note.mdx'];
	await mkdir(path.join(outputDir, 'old/deeper'), { recursive: true });
	await mkdir(path.join(sourceDir, 'app'), { recursive: true });
	await mkdir(path.join(appRoot, 'src/content/wiki/app'), { recursive: true });
	await writeFile(path.join(outputDir, 'old/gone.mdx'), 'deleted from the vault', 'utf8');
	await writeFile(path.join(outputDir, 'app/gone.mdx'), 'deleted from the vault', 'utf8');
	for (const file of foreignFiles) await writeFile(path.join(outputDir, file), 'not generated', 'utf8');
	await writeFile(path.join(appRoot, 'src/content/wiki/app/demo.mdx'), 'previous page', 'utf8');
	await writeFile(path.join(sourceDir, 'app/demo.md'), demoPage, 'utf8');

	await ingestVault({ appRoot, sourceDir });

	const files = (await readdir(outputDir, { recursive: true })).map((file) => file.split(path.sep).join('/'));
	expect(files.filter((file) => path.extname(file)).sort()).toEqual(['app/demo.mdx', ...foreignFiles].sort());
	const replaced = await readFile(path.join(appRoot, 'src/content/wiki/app/demo.mdx'), 'utf8');
	expect(replaced).toContain('title: "Demo"');
	expect(replaced).not.toContain('previous page');
});

test('ingest refuses a dot directory instead of using it', async () => {
	const root = await tempRoot();
	await expect(ingestVault({ appRoot: root, sourceDir: path.join(root, 'wiki'), outputDir: '.' })).rejects.toThrow(
		/Refusing directory target/,
	);
});

const page = (title: string) => `---
title: ${title}
summary: ${title} page
updated: 2026-09-13
---

# ${title}
`;

const sortspec = (lines: string[]) => `---
sorting-spec: |
${lines.map((line) => `    ${line}`).join('\n')}
---
`;

test('ingest sorts the collection by the sortspec it just read, not the one this module was loaded with', async () => {
	const root = await tempRoot();
	const appRoot = path.join(root, 'app');
	const sourceDir = path.join(root, 'wiki');
	await mkdir(path.join(sourceDir, 'app'), { recursive: true });
	await writeFile(path.join(sourceDir, 'app/alpha.md'), page('Alpha'), 'utf8');
	await writeFile(path.join(sourceDir, 'app/beta.md'), page('Beta'), 'utf8');
	const entries = ['Alpha', 'Beta'].map((title): WikiContentEntry => ({
		title,
		category: 'app',
		summary: `${title} page`,
		updated: '2026-09-13',
		slug: `app/${title.toLowerCase()}`,
		segments: ['app', title.toLowerCase()],
	}));
	const sorted = () => [...entries].sort(compareWikiEntries).map((entry) => entry.title);

	for (const order of [
		['Beta', 'Alpha'],
		['Alpha', 'Beta'],
	]) {
		await writeFile(path.join(sourceDir, 'app/sortspec.md'), sortspec(order), 'utf8');
		await ingestVault({ appRoot, sourceDir });
		expect(sorted()).toEqual(order);
	}
});

test('a second ingest of the same input leaves the generated page untouched', async () => {
	const root = await tempRoot();
	const appRoot = path.join(root, 'app');
	const sourceDir = path.join(root, 'wiki');
	await mkdir(path.join(sourceDir, 'app'), { recursive: true });
	await writeFile(path.join(sourceDir, 'app/demo.md'), demoPage, 'utf8');
	const generated = path.join(appRoot, 'src/content/wiki/app/demo.mdx');

	await ingestVault({ appRoot, sourceDir });
	const past = new Date('2020-01-01T00:00:00Z');
	await utimes(generated, past, past);
	await ingestVault({ appRoot, sourceDir });

	expect((await stat(generated)).mtimeMs).toBe(past.getTime());
});
