import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { EcoPagesAppConfig } from '../../../packages/core/src/config/internal-types.ts';
import { loadEcoPagesConfig } from '../../../packages/core/src/config/load-eco-config.ts';
import type { DocsFrontmatter } from '../../../templates/docs-starter/src/content/docs.ts';
import { copyFixtureApp } from '../../../packages/core/__fixtures__/app/copy-fixture-app.ts';
import { ContentScanner } from '../../../packages/processors/content-processor/src/index.ts';

const cliPath = fileURLToPath(new URL('../../../packages/ecopages/bin/cli.js', import.meta.url));
const templateDir = fileURLToPath(new URL('../../../templates/docs-starter', import.meta.url));

/** The section icons are JSX, which this Vitest project does not compile; the twins and sections never read them. */
vi.mock('../../../templates/docs-starter/src/content/section-icons.tsx', () => ({
	gettingStartedIcon: null,
	guidesIcon: null,
}));

const { docs } = await import('../../../templates/docs-starter/src/docs.config.ts');
const { docsFrontmatterSchema } = await import('../../../templates/docs-starter/src/content/docs.ts');

/** The `id` of each `h2` and `h3` of the page's article, the `.prose` region the layout renders it in, in order. */
function articleHeadingIds(html: string): string[] {
	const article = /<div class="prose">[\s\S]*?<\/main>/u.exec(html)?.[0] ?? '';
	return [...article.matchAll(/<h[23]\b[^>]*\sid="([^"]+)"/gu)].map((match) => match[1]!);
}

/** Markdown without its fenced code blocks, whose content may show MDX on purpose. */
function withoutFences(markdown: string): string {
	return markdown.replace(/^```[^\n]*\n[\s\S]*?^```$/gmu, '');
}

describe('the docs starter built on @ecopages/docs-kit', () => {
	let appDir: string;
	let clientDir: string;
	let entries: Awaited<ReturnType<ContentScanner<DocsFrontmatter>['getManifest']>>;
	/** The copy's config, whose content processor `docs.extract` reads entry sources through. */
	let appConfig: EcoPagesAppConfig;

	beforeAll(async () => {
		appDir = copyFixtureApp(templateDir);
		const built = spawnSync(process.execPath, [cliPath, 'build', '--runtime', 'node'], {
			cwd: appDir,
			env: { ...process.env, VITEST: '', NODE_ENV: 'production' },
			encoding: 'utf8',
			timeout: 240_000,
		});
		expect(built.status, `${built.stdout}\n${built.stderr}`).toBe(0);
		clientDir = path.join(appDir, 'dist', 'client');

		const contentRoot = path.join(appDir, 'src', 'content', 'docs');
		entries = await new ContentScanner<DocsFrontmatter>({
			contentRoot,
			schema: docsFrontmatterSchema,
		}).getManifest();
		appConfig = await loadEcoPagesConfig({ cwd: appDir });
		for (const processor of appConfig.processors.values()) processor.setContext(appConfig);
	}, 300_000);

	afterAll(() => {
		if (appDir) rmSync(appDir, { recursive: true, force: true });
	});

	it('builds a static site: no server bundle', () => {
		expect(existsSync(path.join(appDir, 'dist', 'server'))).toBe(false);
	});

	it('writes a Markdown twin for every page, with no import or JSX and one fenced block per code tab', () => {
		expect(entries.length).toBeGreaterThan(0);
		for (const entry of entries.filter((candidate) => docs.urls.markdownTwin(candidate) !== null)) {
			const twin = withoutFences(readFileSync(path.join(clientDir, `docs/${entry.slug}.md`), 'utf8'));
			expect(twin).not.toMatch(/^import /mu);
			expect(twin).not.toMatch(/<\/?[A-Z][\w.]*[\s/>]/u);
		}
		const introduction = readFileSync(path.join(clientDir, 'docs/getting-started/introduction.md'), 'utf8');
		expect(introduction.match(/^```shellscript title="\w+"$/gmu)).toEqual([
			'```shellscript title="npm"',
			'```shellscript title="pnpm"',
			'```shellscript title="bun"',
		]);
	});

	it('extracts sections whose ids are the heading ids of the built article', async () => {
		for (const entry of entries) {
			const html = readFileSync(path.join(clientDir, `docs/${entry.slug}/index.html`), 'utf8');
			const { sections } = await docs.extract(entry, appConfig);
			const ids = sections.filter((section) => section.id !== '').map((section) => section.id);

			expect(ids.length).toBeGreaterThan(0);
			expect(ids).toEqual(articleHeadingIds(html));
		}
	});

	it('lists each twin in llms.txt and advertises it as the page alternate, at the same URL', () => {
		const llms = readFileSync(path.join(clientDir, 'llms.txt'), 'utf8');
		for (const entry of entries) {
			const twinPath = docs.urls.markdownTwin(entry);
			const html = readFileSync(path.join(clientDir, `docs/${entry.slug}/index.html`), 'utf8');
			if (twinPath === null) {
				expect(existsSync(path.join(clientDir, `docs/${entry.slug}.md`))).toBe(false);
				expect(html).not.toContain('type="text/markdown"');
				continue;
			}
			const twin = docs.urls.absolute(twinPath);
			expect(llms).toContain(`(${twin})`);
			expect(html).toContain(`<link rel="alternate" type="text/markdown" href="${twin}"`);
		}
	});
});
