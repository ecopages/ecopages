import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { copyFixtureApp } from '../../../packages/core/__fixtures__/app/copy-fixture-app.ts';
import { miniSearchProvider } from '../../../packages/docs-kit/src/search/minisearch.ts';
import { reservePort } from '../../utils/server-process.ts';

const cliPath = fileURLToPath(new URL('../../../packages/ecopages/bin/cli.js', import.meta.url));
const templateDir = fileURLToPath(new URL('../../../templates/docs-starter', import.meta.url));
const pagePath = '/docs/getting-started/introduction';

/** The opening tag of the first `<tag>` in `html`, or `''` when there is none. */
function openingTag(html: string, tag: string): string {
	return new RegExp(`<${tag}\\b[^>]*>`, 'u').exec(html)?.[0] ?? '';
}

/** A copy of the docs starter with the versions feature on, built in `pageFormat`. */
function copyWithVersions(pageFormat: 'directory' | 'file'): string {
	const appDir = copyFixtureApp(templateDir);
	const configPath = path.join(appDir, 'src', 'docs.config.ts');
	writeFileSync(
		configPath,
		readFileSync(configPath, 'utf8').replace('features: {', 'features: {\n\t\tversions: true,'),
	);
	const ecoConfigPath = path.join(appDir, 'eco.config.ts');
	writeFileSync(
		ecoConfigPath,
		readFileSync(ecoConfigPath, 'utf8').replace(
			'processors: [',
			`build: { pageFormat: '${pageFormat}' },\n\t\tprocessors: [`,
		),
	);
	return appDir;
}

/** Builds `appDir` for `origin`, as the snapshot `version` names, or as the current docs without one. */
function build(appDir: string, origin: string, version = ''): string {
	const built = spawnSync(process.execPath, [cliPath, 'build', '--runtime', 'node'], {
		cwd: appDir,
		env: {
			...process.env,
			VITEST: '',
			NODE_ENV: 'production',
			ECOPAGES_BASE_URL: origin,
			ECOPAGES_DOCS_VERSION: version,
		},
		encoding: 'utf8',
		timeout: 240_000,
	});
	expect(built.status, `${built.stdout}\n${built.stderr}`).toBe(0);
	return path.join(appDir, 'dist', 'client');
}

describe.each([
	{ pageFormat: 'directory', slash: '/', file: (page: string) => `${page}/index.html` },
	{ pageFormat: 'file', slash: '', file: (page: string) => `${page}.html` },
] as const)(
	'the docs starter with the versions feature, in the $pageFormat page format',
	({ pageFormat, slash, file }) => {
		let appDir: string;
		let origin: string;
		let snapshotDir: string;
		let currentDir: string;
		const read = (dir: string, name: string) => readFileSync(path.join(dir, name), 'utf8');
		const pageUrl = `${pagePath}${slash}`;

		beforeAll(async () => {
			appDir = copyWithVersions(pageFormat);
			origin = `http://127.0.0.1:${await reservePort()}`;
			const built = build(appDir, origin, '0.10');
			snapshotDir = path.join(appDir, 'snapshot-0.10');
			renameSync(built, snapshotDir);
			currentDir = build(appDir, origin);
		}, 600_000);

		afterAll(() => {
			if (appDir) rmSync(appDir, { recursive: true, force: true });
		});

		describe('a snapshot built with ECOPAGES_DOCS_VERSION=0.10', () => {
			it('points its canonical link to the same page on the current docs and carries noindex', () => {
				const html = read(snapshotDir, file(pagePath));

				expect(html).toContain(`<link rel="canonical" href="${origin}${pageUrl}"`);
				expect(html).toMatch(/<meta name="robots" content="noindex/u);
				expect(read(snapshotDir, 'index.html')).toMatch(/<meta name="robots" content="noindex/u);
			});

			it('renders the version banner and serves its own links under /0.10', () => {
				const html = read(snapshotDir, file(pagePath));

				const banner = openingTag(html, 'docs-version-banner');
				expect(banner).toContain('manifest-url="/versions.json"');
				expect(banner).toContain('snapshot="0.10"');
				expect(banner).toContain('base-path="/0.10"');
				expect(html).toContain(`href="/0.10${pageUrl}"`);
			});

			it('links Pages from MDX content and its Markdown twin under /0.10, in the page format', () => {
				const nextSteps = '/docs/getting-started/next-steps';

				expect(read(snapshotDir, file(nextSteps))).toContain(`href="/0.10/docs/guides/writing${slash}"`);
				expect(read(snapshotDir, `${nextSteps}.md`)).toContain(`](/0.10/docs/guides/writing${slash})`);
			});

			it('writes no sitemap', () => {
				expect(existsSync(path.join(snapshotDir, 'sitemap.xml'))).toBe(false);
			});

			it('keeps search, llms.txt and the Markdown twins within the snapshot', () => {
				const hits = miniSearchProvider.load(read(snapshotDir, 'search-index.json')).search('Start a project');

				expect(hits.length).toBeGreaterThan(0);
				for (const hit of hits) expect(hit.url.startsWith('/0.10/'), hit.url).toBe(true);
				expect(read(snapshotDir, 'llms.txt')).toContain(`(${origin}/0.10${pagePath}.md)`);
				expect(read(snapshotDir, file(pagePath))).toContain(
					`<link rel="alternate" type="text/markdown" href="${origin}/0.10${pagePath}.md"`,
				);
			});
		});

		describe('the current docs, built without it', () => {
			it('keep the canonical link on the page itself, are indexable and write the sitemap', () => {
				const html = read(currentDir, file(pagePath));

				expect(html).toContain(`<link rel="canonical" href="${origin}${pageUrl}"`);
				expect(html).not.toContain('name="robots"');
				expect(read(currentDir, 'sitemap.xml')).toContain(`<loc>${origin}${pageUrl}</loc>`);
			});

			it('render the version picker but no banner, and link MDX Pages in the page format', () => {
				const html = read(currentDir, file(pagePath));

				expect(openingTag(html, 'docs-version-picker')).toContain('manifest-url="/versions.json"');
				expect(html).not.toContain('<docs-version-banner');
				expect(read(currentDir, file('/docs/getting-started/next-steps'))).toContain(
					`href="/docs/guides/writing${slash}"`,
				);
			});
		});
	},
);
