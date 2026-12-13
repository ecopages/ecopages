import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, test, vi } from 'vitest';
import { readTemplateManifest } from './template-manifest.ts';

const templatesRoot = path.resolve(import.meta.dirname, '../templates');

const seoFiles = [
	'jsx/src/includes/seo.tsx',
	'radiant/src/includes/seo.tsx',
	'react/src/includes/seo.tsx',
	'react-shadcn/src/includes/seo.tsx',
	'react-better-auth/src/includes/seo.tsx',
	'eco-commerce/src/includes/seo.tsx',
	'blog-jsx/src/includes/seo.tsx',
	'blog-react/src/includes/seo.tsx',
	'lit-jsx/src/includes/seo.kita.tsx',
	'ecoshop/src/includes/seo.tsx',
];

const configFiles = [
	'jsx/eco.config.ts',
	'html/eco.config.ts',
	'radiant/eco.config.ts',
	'react/eco.config.ts',
	'react-shadcn/eco.config.ts',
	'blog-jsx/eco.config.ts',
	'blog-react/eco.config.ts',
	'docs-starter/eco.config.ts',
	'blog-jsx/app.ts',
	'blog-react/app.ts',
	'ecoshop/eco.config.ts',
	'ecoshop/app.ts',
];

const read = (relativePath: string) => readFileSync(path.join(templatesRoot, relativePath), 'utf8');

describe('official template contracts', () => {
	afterEach(() => {
		vi.unstubAllEnvs();
	});

	test('the getting-started skill reference names every official template id', () => {
		const manifest = readTemplateManifest();
		const reference = readFileSync(
			path.resolve(
				import.meta.dirname,
				'../apps/docs/src/agent-skills/building-with-ecopages/reference/getting-started.md',
			),
			'utf8',
		);
		const named = new Set(
			[...reference.matchAll(/`([a-z0-9-]+)`|--template ([a-z0-9-]+)/gu)].map((match) => match[1] ?? match[2]),
		);

		assert.deepEqual(
			manifest.templates.map((template) => template.id).filter((id) => !named.has(id)),
			[],
		);
	});

	test('counters serialize count as an attribute', () => {
		for (const file of ['jsx/src/components/counter.tsx', 'radiant/src/components/radiant-counter.tsx']) {
			const source = read(file);
			assert.doesNotMatch(source, /<[a-z]+-counter count=\{/u, `${file} binds count as a property`);
			assert.match(source, /<[a-z]+-counter attr:count=\{count\}/u, `${file} must use attr:count`);
		}
	});

	test('canonical links are the Page URL under the app basePath, not an origin joined by hand', () => {
		for (const file of seoFiles) {
			const source = read(file);
			assert.doesNotMatch(source, /process\.env\.ECOPAGES_BASE_URL\}\//u, `${file} concatenates the raw env`);
			assert.match(
				source,
				/toAbsoluteUrl\(toPagePath\(url\)\)/u,
				`${file} must build canonicals with toAbsoluteUrl`,
			);
		}
	});

	test('site-origin modules export the origin without a trailing slash, and no URL joining helper', async () => {
		vi.stubEnv('ECOPAGES_BASE_URL', 'https://example.com/');
		for (const file of seoFiles) {
			const helperPath = path.join(templatesRoot, file.split('/')[0]!, 'src/lib/site-origin.ts');
			assert.ok(existsSync(helperPath), `${helperPath} is missing`);
			vi.resetModules();
			const helper = (await import(/* @vite-ignore */ pathToFileURL(helperPath).href)) as Record<string, unknown>;
			assert.equal(helper.siteOrigin, 'https://example.com');
			assert.equal(helper.absoluteUrl, undefined, `${helperPath} still exports absoluteUrl`);
		}
	});

	test.each(['blog-jsx', 'blog-react'])(
		'%s RSS links percent-encode a decoded slug under the basePath, as the static export does',
		async (template) => {
			vi.stubEnv('__ECOPAGES_BASE_PATH__', '/site');
			const contentRoot = mkdtempSync(path.join(tmpdir(), 'eco-rss-'));
			try {
				mkdirSync(contentRoot, { recursive: true });
				writeFileSync(
					path.join(contentRoot, '100%.mdx'),
					'---\ntitle: Hundred\ndescription: Percent\ndate: 2026-01-01\n---\nBody\n',
				);
				const outputPath = path.join(contentRoot, 'rss.xml');
				const { generateRss } = (await import(
					/* @vite-ignore */ pathToFileURL(path.join(templatesRoot, template, 'src/content/generate-rss.ts'))
						.href
				)) as typeof import('../templates/blog-jsx/src/content/generate-rss.ts');
				await generateRss({
					appRoot: contentRoot,
					baseUrl: 'https://example.com',
					channel: { title: 'T', description: 'D' },
					contentRoot,
					schema: {
						'~standard': { version: 1, vendor: 'test', validate: (value: unknown) => ({ value }) },
					} as unknown as Parameters<typeof generateRss>[0]['schema'],
					orderBy: (a, b) => a.slug.localeCompare(b.slug),
					outputPath,
				});

				assert.match(
					readFileSync(outputPath, 'utf8'),
					/<link>https:\/\/example\.com\/site\/posts\/100%25\/<\/link>/u,
				);
			} finally {
				rmSync(contentRoot, { recursive: true, force: true });
			}
		},
	);

	test.each(['blog-jsx', 'blog-react'])('%s home cards percent-encode a post slug in its link', (template) => {
		assert.match(
			read(`${template}/src/pages/index.tsx`),
			/withBasePath\(`\/posts\/\$\{encodeURIComponent\(post\.slug\)\}\/`\)/u,
		);
	});

	test('react-better-auth joins its redirect paths to an origin without a trailing slash', () => {
		assert.match(
			read('react-better-auth/src/lib/auth.server.ts'),
			/const baseUrl = \(process\.env\.BETTER_AUTH_URL[^)]*\)\.replace\(\s*\/\\\/\+\$\/u,\s*''/u,
		);
	});

	test('browser targets start at Chrome 112, the first that builds a GET form query with its submitter', () => {
		const targets = readTemplateManifest()
			.templates.flatMap((template) => [
				path.join(template.id, 'eco.config.ts'),
				path.join(template.id, 'app', 'eco.config.ts'),
			])
			.filter((file) => existsSync(path.join(templatesRoot, file)))
			.flatMap((file) =>
				[...read(file).matchAll(/chrome >= (\d+)/gu)].map((match) => ({ file, version: Number(match[1]) })),
			);

		assert.ok(targets.length > 0);
		assert.deepEqual(
			targets.filter((target) => target.version < 112),
			[],
		);
	});

	test('app roots come from the working directory, not the bundled module location', () => {
		for (const file of configFiles) {
			assert.doesNotMatch(
				read(file),
				/import\.meta\.dirname/u,
				`${file} derives the app root from import.meta.dirname`,
			);
		}
	});

	test('every template entry builds from its eco.config.ts, with no inline config the ecopages CLI would refuse', () => {
		const entries = readTemplateManifest().templates.map((template) =>
			existsSync(path.join(templatesRoot, template.id, 'app.ts'))
				? path.join(template.id, 'app.ts')
				: path.join(template.id, 'app', 'app.ts'),
		);
		assert.ok(entries.length > 0);
		for (const entry of entries) {
			assert.ok(
				existsSync(path.join(templatesRoot, path.dirname(entry), 'eco.config.ts')),
				`${entry} has no eco.config.ts`,
			);
			assert.doesNotMatch(
				read(entry),
				/createApp\(\s*\{[^}]*\b(?:userConfig|configFile)\b/su,
				`${entry} passes an inline config`,
			);
		}
	});
});
