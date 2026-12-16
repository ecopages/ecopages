import type { EcoPagesAppConfig } from '@ecopages/core';
import { path } from '@ecopages/file-system/path';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineDocs } from '../config/define-docs.ts';
import type { DefineDocsOptions } from '../config/options.ts';
import { agentSkillFiles, agentSkillsIndexFile, homeTwinFile, notFoundTwinFile } from './index.ts';

const base = {
	site: { title: 'Example', description: 'An example product.' },
	sections: { guides: { title: 'Guides' } },
} satisfies DefineDocsOptions;

const entries = [
	{ slug: 'guides/intro', segments: ['guides', 'intro'], title: 'Intro' },
	{ slug: 'guides/more', segments: ['guides', 'more'], title: 'More' },
];

const srcDir = mkdtempSync(path.join(tmpdir(), 'docs-kit-agent-ready-'));
afterAll(() => rmSync(srcDir, { recursive: true, force: true }));

function writeSkill(dir: string, frontmatter: string, files: Record<string, string> = {}) {
	mkdirSync(path.join(srcDir, dir, 'reference'), { recursive: true });
	writeFileSync(
		path.join(srcDir, dir, 'SKILL.md'),
		`---\n${frontmatter}\n---\n\n# Skill\n\nRead [core](reference/core.md).\n`,
	);
	for (const [file, text] of Object.entries(files)) writeFileSync(path.join(srcDir, dir, file), text);
}

writeSkill(
	'skills/building-with-example',
	'name: building-with-example\ndescription: >-\n  Builds Example sites.\n  Use when scaffolding.',
	{
		'reference/core.md': '# Core\n',
		'notes.txt': 'not served',
	},
);

beforeEach(() => vi.stubEnv('__ECOPAGES_BASE_URL__', 'https://docs.example.test/'));
afterEach(() => vi.unstubAllEnvs());

const appConfig = (overrides: { sitemapPath?: string | null } = {}) =>
	({
		absolutePaths: { srcDir },
		sitemapPath: overrides.sitemapPath === undefined ? '/sitemap.xml' : overrides.sitemapPath,
	}) as unknown as EcoPagesAppConfig;

describe('notFoundTwinFile', () => {
	it('points to the first page twin, llms.txt, the sitemap and home, each absolute', async () => {
		const docs = defineDocs(base);

		expect(await notFoundTwinFile(docs, entries).content({ params: {}, appConfig: appConfig() })).toBe(
			[
				'# Page not found',
				'',
				'This page does not exist on Example. It may have moved or been deleted.',
				'',
				'## Where to go next',
				'',
				'- [Documentation index](https://docs.example.test/docs/guides/intro.md): start at Intro',
				'- [llms.txt](https://docs.example.test/llms.txt): every page of the docs, listed for agents',
				'- [Sitemap](https://docs.example.test/sitemap.xml): every public URL',
				'- [Home](https://docs.example.test/)',
				'',
			].join('\n'),
		);
	});

	it('links the HTML page and leaves out llms.txt and the sitemap when they are off', async () => {
		const docs = defineDocs({ ...base, features: { markdownTwin: false, llmsTxt: false } });

		const body = await notFoundTwinFile(docs, entries).content({
			params: {},
			appConfig: appConfig({ sitemapPath: null }),
		});

		expect(body).toContain('- [Documentation index](https://docs.example.test/docs/guides/intro/): start at Intro');
		expect(body).not.toContain('llms.txt');
		expect(body).not.toContain('sitemap.xml');
	});

	it('links the sitemap under the file name the app writes it to', async () => {
		const body = await notFoundTwinFile(defineDocs(base), entries).content({
			params: {},
			appConfig: appConfig({ sitemapPath: '/map.xml' }),
		});

		expect(body).toContain('- [Sitemap](https://docs.example.test/map.xml): every public URL');
	});

	it("starts at the first section's landing page, at its section's URL, when the section has one", async () => {
		const withLanding = [...entries, { slug: 'guides/index', segments: ['guides', 'index'], title: 'Guides' }];

		const body = await notFoundTwinFile(defineDocs(base), withLanding).content({
			params: {},
			appConfig: appConfig(),
		});

		expect(body).toContain('- [Documentation index](https://docs.example.test/docs/guides.md): start at Guides');
	});

	it('starts at the first page in sidebar order, not in entry order', async () => {
		const docs = defineDocs({
			...base,
			sections: { guides: { title: 'Guides' }, reference: { title: 'Reference' } },
		});
		const unordered = [
			{ slug: 'reference/cli', segments: ['reference', 'cli'], title: 'CLI' },
			{ slug: 'guides/intro', segments: ['guides', 'intro'], title: 'Intro' },
		];

		const body = await notFoundTwinFile(docs, unordered).content({ params: {}, appConfig: appConfig() });

		expect(body).toContain(
			'- [Documentation index](https://docs.example.test/docs/guides/intro.md): start at Intro',
		);
	});

	it('links the first page under the docs root, in the wording the site labels give', async () => {
		const docs = defineDocs({
			...base,
			root: '/wiki',
			labels: { docsIndex: 'Wiki index', llmsTxtNote: 'every note of the wiki' },
		});

		const body = await notFoundTwinFile(docs, entries).content({ params: {}, appConfig: appConfig() });

		expect(body).toContain('- [Wiki index](https://docs.example.test/wiki/guides/intro.md): start at Intro');
		expect(body).toContain('- [llms.txt](https://docs.example.test/llms.txt): every note of the wiki');
	});

	it('fails naming the mismatch when the route file exists but notFoundTwin is off', () => {
		expect(() => notFoundTwinFile(defineDocs({ ...base, features: { notFoundTwin: false } }), entries)).toThrow(
			'features.notFoundTwin is off',
		);
	});
});

describe('homeTwinFile', () => {
	it('starts with the site title and description, lists the pages as llms.txt does, then links llms.txt', async () => {
		const body = await homeTwinFile(defineDocs({ ...base, features: { homeTwin: true } }), entries).content({
			params: {},
			appConfig: appConfig(),
		});

		expect(body).toBe(
			[
				'# Example',
				'',
				'> An example product.',
				'',
				'## Guides',
				'',
				'- [Guides](https://docs.example.test/docs/guides.md)',
				'- [Intro](https://docs.example.test/docs/guides/intro.md)',
				'- [More](https://docs.example.test/docs/guides/more.md)',
				'',
				'## Full index',
				'',
				'- [llms.txt](https://docs.example.test/llms.txt)',
				'',
			].join('\n'),
		);
	});

	it('leaves the llms.txt link out when that feature is off', async () => {
		const docs = defineDocs({ ...base, features: { homeTwin: true, llmsTxt: false } });

		const body = await homeTwinFile(docs, entries).content({ params: {}, appConfig: appConfig() });

		expect(body).toMatch(/^# Example\n\n> An example product\.\n/u);
		expect(body).not.toContain('llms.txt');
	});

	it('fails naming the mismatch when the route file exists but homeTwin is off', () => {
		expect(() => homeTwinFile(defineDocs(base), entries)).toThrow('features.homeTwin is off');
	});
});

describe('agent skills', () => {
	const docs = defineDocs({ ...base, features: { agentSkills: { skills: ['skills/building-with-example'] } } });

	it('indexes each skill as a skill-md entry with the SHA-256 digest of its SKILL.md', async () => {
		const digest = createHash('sha256')
			.update(readFileSync(path.join(srcDir, 'skills/building-with-example/SKILL.md')))
			.digest('hex');

		expect(await agentSkillsIndexFile(docs).content({ params: {}, appConfig: appConfig() })).toEqual({
			$schema: 'https://schemas.agentskills.io/discovery/0.2.0/schema.json',
			skills: [
				{
					name: 'building-with-example',
					type: 'skill-md',
					description: 'Builds Example sites. Use when scaffolding.',
					url: 'building-with-example/SKILL.md',
					digest: `sha256:${digest}`,
				},
			],
		});
	});

	it('serves every Markdown file of a skill under its name, keeping its path, and no other file', async () => {
		const file = agentSkillFiles(docs);

		expect(await file.paths!({ appConfig: appConfig(), runtimeOrigin: '' })).toEqual([
			{ params: { path: ['building-with-example', 'SKILL'] } },
			{ params: { path: ['building-with-example', 'reference', 'core'] } },
		]);
		expect(
			await file.content({
				params: { path: ['building-with-example', 'reference', 'core'] },
				appConfig: appConfig(),
			}),
		).toBe('# Core\n');
		await expect(
			file.content({ params: { path: ['building-with-example', 'notes'] }, appConfig: appConfig() }),
		).rejects.toThrow('No agent skill file');
	});

	const indexOf = (skills: string[]) =>
		agentSkillsIndexFile(defineDocs({ ...base, features: { agentSkills: { skills } } })).content({
			params: {},
			appConfig: appConfig(),
		});

	it.each([
		['name: Building\ndescription: Something.', 'name must be'],
		['name: ok-name', 'description must be a non-empty string'],
		[`name: ok-name\ndescription: ${'x'.repeat(1025)}`, 'description must be at most 1024 characters'],
		['- name\n- description', 'frontmatter that is not a YAML mapping'],
	])('fails the build on a skill whose frontmatter is %j', async (frontmatter, problem) => {
		writeSkill('skills/broken', frontmatter);

		await expect(indexOf(['skills/broken'])).rejects.toThrow(problem);
	});

	it('fails the build on a SKILL.md without frontmatter', async () => {
		mkdirSync(path.join(srcDir, 'skills/bare'), { recursive: true });
		writeFileSync(path.join(srcDir, 'skills/bare/SKILL.md'), '# Skill\n');

		await expect(indexOf(['skills/bare'])).rejects.toThrow('has no YAML frontmatter');
	});

	it('fails the build on a skill folder with no SKILL.md', async () => {
		mkdirSync(path.join(srcDir, 'skills/empty'), { recursive: true });

		await expect(indexOf(['skills/empty'])).rejects.toThrow(
			`${path.join(srcDir, 'skills/empty/SKILL.md')} does not exist`,
		);
	});

	it('fails the build on a skill whose folder is not named after it', async () => {
		writeSkill('skills/building', 'name: building-with-example\ndescription: Builds.');

		await expect(indexOf(['skills/building'])).rejects.toThrow(
			`${path.join(srcDir, 'skills/building')}: the folder must be named after its skill, "building-with-example" in ${path.join(srcDir, 'skills/building/SKILL.md')}.`,
		);
	});

	it('fails the build on two skills with the same name', async () => {
		writeSkill('other/building-with-example', 'name: building-with-example\ndescription: Again.');

		await expect(indexOf(['skills/building-with-example', 'other/building-with-example'])).rejects.toThrow(
			'two skills are named "building-with-example"',
		);
	});

	it('fails naming the mismatch when the route file exists but agentSkills is not set', () => {
		expect(() => agentSkillsIndexFile(defineDocs(base))).toThrow('features.agentSkills is not set');
		expect(() => agentSkillFiles(defineDocs(base))).toThrow('features.agentSkills is not set');
	});
});
