import type { EcoPagesUserConfig } from '@ecopages/core/config';
import { CONTENT_PROCESSOR_NAME } from '@ecopages/content-processor';
import { contentProcessorPlugin } from '@ecopages/content-processor/plugin';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
import { path } from '@ecopages/file-system/path';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineDocs } from '../config/define-docs.ts';
import { docsFrontmatterSchema } from '../config/frontmatter.ts';
import type { DefineDocsOptions } from '../config/options.ts';
import { withDocs } from './index.ts';

const base = {
	site: { title: 'Example', description: 'An example product.', image: '/og.png' },
	sections: { guides: { title: 'Guides' } },
} satisfies DefineDocsOptions;

let rootDir: string;

function addRouteFile(file: string) {
	const target = path.join(rootDir, 'src/pages', file);
	mkdirSync(path.dirname(target), { recursive: true });
	writeFileSync(target, 'export default {};\n');
}

beforeEach(() => {
	vi.stubEnv('ECOPAGES_DOCS_VERSION', '');
	rootDir = mkdtempSync(path.join(tmpdir(), 'docs-kit-app-'));
	for (const file of [
		'llms.txt.file.ts',
		'search-index.json.file.ts',
		'docs/[...slug].md.file.ts',
		'404.md.file.ts',
		'index.md.file.ts',
	])
		addRouteFile(file);
});
afterEach(() => rmSync(rootDir, { recursive: true, force: true }));

describe('withDocs', () => {
	it('puts Ecopages JSX and the content processor before the site plugins', () => {
		const siteProcessor = { name: 'site-css' } as never;
		const config = withDocs(defineDocs(base), { rootDir, processors: [siteProcessor] });

		expect(config.integrations?.map((integration) => integration.name)).toEqual(['ecopages-jsx']);
		expect(config.processors?.map((processor) => processor.name)).toEqual([
			CONTENT_PROCESSOR_NAME,
			'@ecopages/docs-kit',
			'site-css',
		]);
	});

	it('accepts a collection named after an inherited object property', () => {
		expect(() =>
			withDocs(
				defineDocs(base),
				{ rootDir },
				{ collections: { constructor: { contentDir: 'content/api', schema: docsFrontmatterSchema } } },
			),
		).not.toThrow();
	});

	it('merges the sitemap, the default metadata and the watch paths over the kit ones', () => {
		const config = withDocs(
			defineDocs(base),
			{
				rootDir,
				sitemap: { extraUrls: ['/changelog.txt'], exclude: ['/drafts/**'] },
				defaultMetadata: { title: 'Example | Docs', description: 'An example product.', keywords: ['x'] },
				additionalWatchPaths: ['src/data'],
			},
			{ collections: { dev: { contentDir: 'content/dev', schema: docsFrontmatterSchema } } },
		);

		expect(config.sitemap).toEqual({
			enabled: true,
			extraUrls: ['/llms.txt', '/changelog.txt'],
			exclude: ['/404', '/500', '/drafts/**'],
		});
		expect(config.defaultMetadata).toEqual({
			title: 'Example | Docs',
			description: 'An example product.',
			image: '/og.png',
			keywords: ['x'],
		});
		expect(config.additionalWatchPaths).toEqual(['src/content/docs', 'src/content/dev', 'src/data']);
	});

	it('takes the default metadata from the site', () => {
		expect(withDocs(defineDocs(base), { rootDir }).defaultMetadata).toEqual({
			title: 'Example',
			description: 'An example product.',
			image: '/og.png',
		});
	});

	it('fails when the site registers Ecopages JSX or the content processor itself', () => {
		const docs = defineDocs(base);

		expect(() => withDocs(docs, { rootDir, integrations: [ecopagesJsxPlugin()] })).toThrow(
			'config.integrations registers ecopagesJsxPlugin()',
		);
		expect(() =>
			withDocs(docs, { rootDir, processors: [contentProcessorPlugin({ options: { collections: {} } })] }),
		).toThrow('config.processors registers contentProcessorPlugin()');
	});

	describe('route files', () => {
		const setUp = (config: EcoPagesUserConfig) => {
			const check = config.processors!.find((processor) => processor.name === '@ecopages/docs-kit')!;
			check.setContext({ rootDir, absolutePaths: { pagesDir: path.join(rootDir, 'src/pages') } } as never);
			return check.setup();
		};

		it.each([
			{ file: 'llms.txt.file', feature: 'llmsTxt' },
			{ file: 'search-index.json.file', feature: 'search' },
			{ file: 'docs/[...slug].md.file', feature: 'markdownTwin' },
			{ file: '404.md.file', feature: 'notFoundTwin' },
		])(
			'fails setup naming $file.ts when $feature is on and needs none when it is off',
			async ({ file, feature }) => {
				rmSync(path.join(rootDir, `src/pages/${file}.ts`));

				await expect(setUp(withDocs(defineDocs(base), { rootDir }))).rejects.toThrow(
					`${path.join(rootDir, `src/pages/${file}.ts`)} is missing`,
				);
				await expect(
					setUp(withDocs(defineDocs({ ...base, features: { [feature]: false } }), { rootDir })),
				).resolves.toBeUndefined();
			},
		);

		it.each([
			{ root: '/wiki', file: 'wiki/[...slug].md.file' },
			{ root: '/', file: '[...slug].md.file' },
		])('looks for the twin route under the root $root, at $file.ts', async ({ root, file }) => {
			const docs = defineDocs({ ...base, root });

			await expect(setUp(withDocs(docs, { rootDir }))).rejects.toThrow(
				`${path.join(rootDir, `src/pages/${file}.ts`)} is missing`,
			);
			addRouteFile(`${file}.ts`);
			await expect(setUp(withDocs(docs, { rootDir }))).resolves.toBeUndefined();
		});

		it.each([
			{ features: { agentSkills: { skills: ['skills/a'] } }, file: '.well-known/agent-skills/index.json.file' },
			{ features: { agentSkills: { skills: ['skills/a'] } }, file: '.well-known/agent-skills/[...path].md.file' },
		] as const)('requires $file.ts only when its feature is set', async ({ features, file }) => {
			const docs = defineDocs({ ...base, features });
			for (const route of [
				'.well-known/agent-skills/index.json.file.ts',
				'.well-known/agent-skills/[...path].md.file.ts',
			])
				if (route !== `${file}.ts`) addRouteFile(route);

			await expect(setUp(withDocs(docs, { rootDir }))).rejects.toThrow(
				`${path.join(rootDir, `src/pages/${file}.ts`)} is missing`,
			);
			await expect(setUp(withDocs(defineDocs(base), { rootDir }))).resolves.toBeUndefined();
		});

		it('builds a site without index.md.file.ts, and requires it once homeTwin is on', async () => {
			rmSync(path.join(rootDir, 'src/pages/index.md.file.ts'));

			await expect(setUp(withDocs(defineDocs(base), { rootDir }))).resolves.toBeUndefined();
			await expect(
				setUp(withDocs(defineDocs({ ...base, features: { homeTwin: true } }), { rootDir })),
			).rejects.toThrow(`${path.join(rootDir, 'src/pages/index.md.file.ts')} is missing`);
		});

		it('accepts a route file with a .js extension', async () => {
			renameSync(
				path.join(rootDir, 'src/pages/llms.txt.file.ts'),
				path.join(rootDir, 'src/pages/llms.txt.file.js'),
			);

			await expect(setUp(withDocs(defineDocs(base), { rootDir }))).resolves.toBeUndefined();
		});
	});

	it('fails when an extra collection reuses the name of the docs collection', () => {
		const docs = defineDocs(base);

		expect(() =>
			withDocs(
				docs,
				{ rootDir },
				{ collections: { docs: { contentDir: 'content/other', schema: docsFrontmatterSchema } } },
			),
		).toThrow('options.collections has a collection named "docs"');
	});

	describe('with the versions feature on', () => {
		const versioned = { ...base, features: { versions: true } } satisfies DefineDocsOptions;
		const writePackage = (version: string) =>
			writeFileSync(path.join(rootDir, 'package.json'), JSON.stringify({ name: 'site', version }));

		it('builds the current docs at the site basePath, indexable, with the sitemap, without ECOPAGES_DOCS_VERSION', () => {
			vi.stubEnv('ECOPAGES_DOCS_VERSION', '');
			const config = withDocs(defineDocs(versioned), { rootDir, basePath: '/repo' });

			expect(config.basePath).toBe('/repo');
			expect(config.sitemap?.enabled).toBe(true);
			expect(config.defaultMetadata?.robots).toBeUndefined();
		});

		it('builds a snapshot under the site basePath, noindex and without a sitemap, for ECOPAGES_DOCS_VERSION', () => {
			vi.stubEnv('ECOPAGES_DOCS_VERSION', '0.10');
			const config = withDocs(defineDocs(versioned), { rootDir, basePath: '/repo/', sitemap: { enabled: true } });

			expect(config.basePath).toBe('/repo/0.10');
			expect(config.sitemap?.enabled).toBe(false);
			expect(config.defaultMetadata?.robots).toEqual({ index: false });
		});

		it("reads the site basePath with core's rule, so a snapshot of an invalid one fails as core does", () => {
			vi.stubEnv('ECOPAGES_DOCS_VERSION', '0.10');
			expect(withDocs(defineDocs(versioned), { rootDir, basePath: ' repo/ ' }).basePath).toBe('/repo/0.10');
			expect(() => withDocs(defineDocs(versioned), { rootDir, basePath: '/assets' })).toThrow(
				'Invalid basePath "/assets": it cannot start with "/assets"',
			);
		});

		it.each([
			['minor', '1.4.2', '/1.4'],
			['major', '1.4.2', '/1'],
		] as const)(
			'derives the snapshot id per %s from package.json %s for ECOPAGES_DOCS_VERSION=package',
			(per, version, basePath) => {
				vi.stubEnv('ECOPAGES_DOCS_VERSION', 'package');
				writePackage(version);
				const config = withDocs(defineDocs({ ...base, features: { versions: { per } } }), { rootDir });

				expect(config.basePath).toBe(basePath);
			},
		);

		it('fails on an ECOPAGES_DOCS_VERSION that is not a version id, or a package.json without a version', () => {
			vi.stubEnv('ECOPAGES_DOCS_VERSION', '0.10.2');
			expect(() => withDocs(defineDocs(versioned), { rootDir })).toThrow(
				'ECOPAGES_DOCS_VERSION must be a version id such as "0.12" or "1", or "package". Got "0.10.2"',
			);
			vi.stubEnv('ECOPAGES_DOCS_VERSION', 'package');
			writePackage('next');
			expect(() => withDocs(defineDocs(versioned), { rootDir })).toThrow('has no version such as "0.12.3"');
		});

		it('fails on ECOPAGES_DOCS_VERSION while the feature is off, and on a site basePath that ends in a version', () => {
			vi.stubEnv('ECOPAGES_DOCS_VERSION', '0.10');
			expect(() => withDocs(defineDocs(base), { rootDir })).toThrow('features.versions is off');
			vi.stubEnv('ECOPAGES_DOCS_VERSION', '');
			expect(() => withDocs(defineDocs(versioned), { rootDir, basePath: '/v/2' })).toThrow(
				'basePath "/v/2" ends in a version',
			);
		});
	});
});
