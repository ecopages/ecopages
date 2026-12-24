import { mkdir, mkdtemp, readdir, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { compareWikiEntries, type WikiContentEntry } from '../../content/wiki';
import { copySources, ingestVault } from './ingest.ts';

const roots: string[] = [];

afterEach(async () => {
	await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function tempRoot(): Promise<string> {
	const root = await mkdtemp(path.join(tmpdir(), 'llm-wiki-ingest-'));
	roots.push(root);
	return root;
}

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

	const files = await readdir(outputDir, { recursive: true });
	expect(files.filter((file) => path.extname(file)).sort()).toEqual(['app/demo.mdx', ...foreignFiles].sort());
	const replaced = await readFile(path.join(appRoot, 'src/content/wiki/app/demo.mdx'), 'utf8');
	expect(replaced).toContain('title: "Demo"');
	expect(replaced).not.toContain('previous page');
});

test('copySources deletes the copy of a source that is gone', async () => {
	const root = await tempRoot();
	const sourcesDir = path.join(root, 'sources');
	const outputDir = path.join(root, 'public-sources');
	await mkdir(sourcesDir, { recursive: true });
	await mkdir(outputDir, { recursive: true });
	await writeFile(path.join(sourcesDir, 'kept.md'), 'kept', 'utf8');
	await writeFile(path.join(outputDir, 'kept.md'), 'previous copy', 'utf8');
	await writeFile(path.join(outputDir, 'removed.md'), 'old copy', 'utf8');
	await writeFile(path.join(outputDir, 'chart.png'), 'not generated', 'utf8');

	await copySources({ sourcesDir, outputDir });

	expect((await readdir(outputDir)).sort()).toEqual(['chart.png', 'kept.md']);
	expect(await readFile(path.join(outputDir, 'kept.md'), 'utf8')).toBe('kept');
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

test('a second ingest and copy of the same input leave the generated page and the source copy untouched', async () => {
	const root = await tempRoot();
	const appRoot = path.join(root, 'app');
	const sourceDir = path.join(root, 'wiki');
	const sourcesDir = path.join(root, 'sources');
	const sourcesOutputDir = path.join(root, 'public-sources');
	await mkdir(path.join(sourceDir, 'app'), { recursive: true });
	await mkdir(sourcesDir, { recursive: true });
	await writeFile(path.join(sourceDir, 'app/demo.md'), demoPage, 'utf8');
	await writeFile(path.join(sourcesDir, 'cited.md'), 'cited', 'utf8');
	const generated = path.join(appRoot, 'src/content/wiki/app/demo.mdx');
	const copied = path.join(sourcesOutputDir, 'cited.md');
	const run = async () => {
		await ingestVault({ appRoot, sourceDir });
		await copySources({ sourcesDir, outputDir: sourcesOutputDir });
	};

	await run();
	const past = new Date('2020-01-01T00:00:00Z');
	await Promise.all([utimes(generated, past, past), utimes(copied, past, past)]);
	await run();

	expect((await stat(generated)).mtimeMs).toBe(past.getTime());
	expect((await stat(copied)).mtimeMs).toBe(past.getTime());
});
