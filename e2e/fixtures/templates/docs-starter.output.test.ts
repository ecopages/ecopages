import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { EcoPagesAppConfig } from '../../../packages/core/src/config/internal-types.ts';
import { loadEcoPagesConfig } from '../../../packages/core/src/config/load-eco-config.ts';
import { copyFixtureApp } from '../../../packages/core/__fixtures__/app/copy-fixture-app.ts';
import { ContentScanner } from '../../../packages/processors/content-processor/src/index.ts';
import { docsFrontmatterSchema, type DocsFrontmatter } from '../../../packages/docs-kit/src/config/frontmatter.ts';
import { extractEntry } from '../../../packages/docs-kit/src/files/extract-entry.ts';
import { contentRemarkPlugins } from '../../../packages/docs-kit/src/mdx/content-remark-plugins.ts';
import { miniSearchProvider } from '../../../packages/docs-kit/src/search/minisearch.ts';
import { searchHitHref } from '../../../packages/docs-kit/src/search/types.ts';
import { stopProcessTree } from '../../utils/process-tree.ts';
import { reservePort, spawnServer, waitForServedOrigin, type ServerProcess } from '../../utils/server-process.ts';

const cliPath = fileURLToPath(new URL('../../../packages/ecopages/bin/cli.js', import.meta.url));
const templateDir = fileURLToPath(new URL('../../../templates/docs-starter', import.meta.url));

/** The section icons are JSX, which this Vitest project does not compile; the twins and sections never read them. */
vi.mock('../../../templates/docs-starter/src/content/section-icons.tsx', () => ({
	gettingStartedIcon: null,
	guidesIcon: null,
}));

const { docs } = await import('../../../templates/docs-starter/src/docs.config.ts');

/** The `id` of each `h2` and `h3` of the page's article, the `<article>` the kit's docs layout renders it in, in order. */
function articleHeadingIds(html: string): string[] {
	const article = /<article class="docs-layout__article prose">[\s\S]*?<\/article>/u.exec(html)?.[0] ?? '';
	return [...article.matchAll(/<h[23]\b[^>]*\sid="([^"]+)"/gu)].map((match) => match[1]!);
}

/**
 * Starts an `ecopages` command that serves the app on `port`, and reads `llms.txt` under `basePath` once it listens.
 *
 * @remarks
 * `ECOPAGES_BASE_URL` is cleared, so the dev server's `baseUrl` is the origin it binds.
 */
async function serve(
	appDir: string,
	args: string[],
	port: number,
	basePath = '',
): Promise<{ server: ServerProcess; llms: string }> {
	const server = spawnServer(process.execPath, [cliPath, ...args, '--runtime', 'node', '--port', String(port)], {
		cwd: appDir,
		env: { ...process.env, VITEST: '', ECOPAGES_BASE_URL: '', ECOPAGES_HOSTNAME: '127.0.0.1' },
	});
	try {
		const origin = await waitForServedOrigin(server, { timeoutMs: 120_000 });
		const response = await fetch(`${origin}${basePath}/llms.txt`);
		expect(response.status, server.output()).toBe(200);
		return { server, llms: await response.text() };
	} catch (error) {
		await stopProcessTree(server.child);
		throw error;
	}
}

/** The target of every Markdown link in an `llms.txt`. */
function llmsLinks(llms: string): string[] {
	return [...llms.matchAll(/\]\((https?:\/\/[^)\s]+)\)/gu)].map((match) => match[1]!);
}

/**
 * Builds a copy of the template with `basePath` added to its app config.
 *
 * @returns The copy's directory and the origin its build's `baseUrl` names.
 */
async function buildUnderBasePath(basePath: string): Promise<{ appDir: string; origin: string }> {
	const appDir = copyFixtureApp(templateDir);
	const configPath = path.join(appDir, 'eco.config.ts');
	const config = readFileSync(configPath, 'utf8');
	writeFileSync(configPath, config.replace('withDocs(docs, {', `withDocs(docs, {\n\t\tbasePath: '${basePath}',`));
	const origin = `http://127.0.0.1:${await reservePort()}`;
	const built = spawnSync(process.execPath, [cliPath, 'build', '--runtime', 'node'], {
		cwd: appDir,
		env: { ...process.env, VITEST: '', NODE_ENV: 'production', ECOPAGES_BASE_URL: origin },
		encoding: 'utf8',
		timeout: 240_000,
	});
	expect(built.status, `${built.stdout}\n${built.stderr}`).toBe(0);
	return { appDir, origin };
}

/** Every site-relative URL a page's markup requests or links to: `href` and `src` values that start with one `/`. */
function siteRelativeUrls(html: string): string[] {
	return [...html.matchAll(/\s(?:href|src)="(\/(?!\/)[^"]*)"/gu)].map((match) => match[1]!);
}

/** Markdown without its fenced code blocks, whose content may show MDX on purpose. */
function withoutFences(markdown: string): string {
	return markdown.replace(/^```[^\n]*\n[\s\S]*?^```$/gmu, '');
}

describe('the docs starter built on @ecopages/docs-kit', () => {
	let appDir: string;
	let clientDir: string;
	let entries: Awaited<ReturnType<ContentScanner<DocsFrontmatter>['getManifest']>>;
	/** The copy's config, whose content processor extraction reads entry sources through. */
	let appConfig: EcoPagesAppConfig;
	/** The origin the build's `baseUrl` names, where `ecopages preview --serve-only` serves `dist/`. */
	let origin: string;
	const servers: ServerProcess[] = [];

	beforeAll(async () => {
		appDir = copyFixtureApp(templateDir);
		origin = `http://127.0.0.1:${await reservePort()}`;
		const built = spawnSync(process.execPath, [cliPath, 'build', '--runtime', 'node'], {
			cwd: appDir,
			env: { ...process.env, VITEST: '', NODE_ENV: 'production', ECOPAGES_BASE_URL: origin },
			encoding: 'utf8',
			timeout: 240_000,
		});
		expect(built.status, `${built.stdout}\n${built.stderr}`).toBe(0);
		clientDir = path.join(appDir, 'dist', 'client');

		const contentRoot = path.join(appDir, 'src', 'content', 'docs');
		entries = await new ContentScanner<DocsFrontmatter>({
			contentRoot,
			extensions: ['.mdx'],
			schema: docsFrontmatterSchema,
		}).getManifest();
		appConfig = await loadEcoPagesConfig({ cwd: appDir });
		for (const processor of appConfig.processors.values()) processor.setContext(appConfig);
	}, 300_000);

	afterAll(async () => {
		for (const server of servers.splice(0)) await stopProcessTree(server.child);
		if (appDir) rmSync(appDir, { recursive: true, force: true });
	});

	it('builds a static site: no server bundle', () => {
		expect(existsSync(path.join(appDir, 'dist', 'server'))).toBe(false);
	});

	it('gives the error pages an absolute og:image on the build origin', () => {
		for (const page of ['404.html', '500.html']) {
			const html = readFileSync(path.join(clientDir, page), 'utf8');
			expect(html, page).toContain(`<meta property="og:image" content="${origin}/assets/images/default-og.png"`);
		}
	});

	it('writes a Markdown twin for every page, with no import or JSX and one fenced block per code tab', () => {
		expect(entries.length).toBeGreaterThan(0);
		for (const entry of entries.filter((candidate) => docs.urls.markdownTwin(candidate) !== null)) {
			const twin = withoutFences(readFileSync(path.join(clientDir, `${docs.urls.markdownTwin(entry)}`), 'utf8'));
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

	it('writes /index.md for the home page and advertises it from the home page head', () => {
		const home = readFileSync(path.join(clientDir, 'index.md'), 'utf8');
		const html = readFileSync(path.join(clientDir, 'index.html'), 'utf8');

		expect(home.startsWith(`# ${docs.site.title}\n`)).toBe(true);
		expect(home).toContain(`(${origin}/docs/getting-started/introduction.md)`);
		expect(html).toContain(`<link rel="alternate" type="text/markdown" href="${origin}/index.md"`);
	});

	it('publishes /about, /contact and /privacy with at least 500 characters each and the Organization JSON-LD', () => {
		for (const page of ['about', 'contact', 'privacy']) {
			const html = readFileSync(path.join(clientDir, page, 'index.html'), 'utf8');
			const text = (/<article[^>]*>([\s\S]*?)<\/article>/u.exec(html)?.[1] ?? '').replace(/<[^>]+>/gu, '');

			expect(text.length, page).toBeGreaterThanOrEqual(500);
			expect(html, page).toContain('"@type":"Organization"');
		}
		const home = readFileSync(path.join(clientDir, 'index.html'), 'utf8');
		expect(home).toContain('<a href="/about/">');
		expect(home).toContain('<a href="/contact/">');
		expect(home).toContain('<a href="/privacy/">');
	});

	it('extracts sections whose ids are the heading ids of the built article', async () => {
		for (const entry of entries) {
			const html = readFileSync(path.join(clientDir, `${docs.urls.page(entry)}/index.html`), 'utf8');
			const { sections } = await extractEntry(docs, entry, appConfig, contentRemarkPlugins());
			const ids = sections.filter((section) => section.id !== '').map((section) => section.id);

			expect(ids.length).toBeGreaterThan(0);
			expect(ids).toEqual(articleHeadingIds(html));
		}
	});

	it('writes the search index as a static file whose heading results link to ids of the built article', () => {
		const index = miniSearchProvider.load(readFileSync(path.join(clientDir, 'search-index.json'), 'utf8'));
		const [hit] = index.search('Start a project');

		expect(searchHitHref(hit!)).toBe('/docs/getting-started/introduction/#start-a-project');
		const html = readFileSync(path.join(clientDir, 'docs/getting-started/introduction/index.html'), 'utf8');
		expect(articleHeadingIds(html)).toContain(hit!.anchor);
		expect(html).toContain(`<docs-search index-url="${docs.urls.searchIndex()}"`);
	});

	it('lists each twin in llms.txt and advertises it as the page alternate, at the same URL', () => {
		const llms = readFileSync(path.join(clientDir, 'llms.txt'), 'utf8');
		for (const entry of entries) {
			const twinPath = docs.urls.markdownTwin(entry);
			const html = readFileSync(path.join(clientDir, `${docs.urls.page(entry)}/index.html`), 'utf8');
			if (twinPath === null) {
				expect(existsSync(path.join(clientDir, `${docs.urls.page(entry)}.md`))).toBe(false);
				expect(html).not.toContain('type="text/markdown"');
				continue;
			}
			const twin = `${origin}${twinPath}`;
			expect(llms).toContain(`(${twin})`);
			expect(html).toContain(`<link rel="alternate" type="text/markdown" href="${twin}"`);
		}
	});

	it(
		'serves every llms.txt link, a page and its Markdown twin apart, from the built site',
		{ timeout: 120_000 },
		async () => {
			const preview = await serve(appDir, ['preview', '--serve-only'], Number(new URL(origin).port));
			servers.push(preview.server);
			const links = llmsLinks(preview.llms);

			expect(links.length).toBeGreaterThan(0);
			for (const link of links) {
				expect(link.startsWith(`${origin}/`), link).toBe(true);
				expect((await fetch(link)).status, link).toBe(200);
			}
			const page = await fetch(`${origin}/docs/getting-started/introduction`);
			const twin = await fetch(`${origin}/docs/getting-started/introduction.md`);
			const searchIndex = await fetch(`${origin}${docs.urls.searchIndex()}`);
			expect([page.status, twin.status, searchIndex.status]).toEqual([200, 200, 200]);
			expect(await page.text()).toContain('<html');
			expect(await twin.text()).not.toContain('<html');
		},
	);

	it('links llms.txt to the origin ecopages dev binds and serves every link', { timeout: 180_000 }, async () => {
		const port = await reservePort();
		const dev = await serve(appDir, ['dev'], port);
		servers.push(dev.server);
		const links = llmsLinks(dev.llms);

		expect(links.length).toBeGreaterThan(0);
		for (const link of links) {
			expect(new URL(link).port, link).toBe(String(port));
			expect((await fetch(link)).status, link).toBe(200);
		}
		const page = await fetch(`http://127.0.0.1:${port}/docs/getting-started/introduction`);
		expect(page.status).toBe(200);
		expect(await page.text()).toContain('<html');
	});

	/** Windows has no SIGTERM: `stopProcessTree()` ends the preview with `taskkill /F`, which no process can handle. */
	it.skipIf(process.platform === 'win32')(
		'leaves no server bundle once the dev server, the serve-only preview and a building preview stop',
		{ timeout: 240_000 },
		async () => {
			for (const server of servers.splice(0)) await stopProcessTree(server.child);
			expect(existsSync(path.join(appDir, 'dist', 'server'))).toBe(false);

			const preview = await serve(appDir, ['preview'], await reservePort());
			servers.push(preview.server);
			expect(existsSync(path.join(appDir, 'dist', 'server', 'app.mjs')), 'the graph serves the preview').toBe(
				true,
			);
			await stopProcessTree(preview.server.child);

			expect(existsSync(path.join(appDir, 'dist', 'server')), preview.server.output()).toBe(false);
			expect(existsSync(path.join(clientDir, 'llms.txt'))).toBe(true);
		},
	);
});

describe('the docs starter served under a basePath', () => {
	const basePath = '/handbook';
	let appDir: string;
	let origin: string;
	let server: ServerProcess | undefined;

	beforeAll(async () => {
		({ appDir, origin } = await buildUnderBasePath(basePath));
		server = (await serve(appDir, ['preview', '--serve-only'], Number(new URL(origin).port), basePath)).server;
	}, 360_000);

	afterAll(async () => {
		if (server) await stopProcessTree(server.child);
		if (appDir) rmSync(appDir, { recursive: true, force: true });
	});

	it('serves the pages under the prefix and nothing outside it', async () => {
		for (const page of ['/', '/docs/getting-started/introduction']) {
			const response = await fetch(`${origin}${basePath}${page}`);
			expect(response.status, page).toBe(200);
			expect(await response.text(), page).toContain('<html');
		}
		expect((await fetch(`${origin}/docs/getting-started/introduction`)).status).toBe(404);
	});

	it('links and loads every asset and link of a docs page under the prefix, its article included', async () => {
		const html = await (await fetch(`${origin}${basePath}/docs/getting-started/introduction`)).text();
		const urls = siteRelativeUrls(html);

		expect(urls).toContain(`${basePath}/llms.txt`);
		const assets = urls.filter((url) => url.startsWith(`${basePath}/assets/`));

		expect(urls.filter((url) => url !== basePath && !url.startsWith(`${basePath}/`))).toEqual([]);
		expect(assets.some((url) => url.endsWith('.css'))).toBe(true);
		expect(assets.some((url) => url.endsWith('.js'))).toBe(true);
		for (const url of new Set(urls)) {
			expect((await fetch(`${origin}${url}`)).status, url).toBe(200);
		}
	});

	it('serves the search index under the prefix, from the URL the palette fetches, with results linking under it', async () => {
		const html = await (await fetch(`${origin}${basePath}/docs/getting-started/introduction`)).text();
		const response = await fetch(`${origin}${basePath}/search-index.json`);
		const hits = miniSearchProvider.load(await response.text()).search('docs');

		expect(html).toContain(`<docs-search index-url="${basePath}/search-index.json"`);
		expect(response.status).toBe(200);
		expect(hits.length).toBeGreaterThan(0);
		for (const hit of hits) {
			expect(hit.url.startsWith(`${basePath}/docs/`), hit.url).toBe(true);
			expect((await fetch(`${origin}${hit.url}`)).status, hit.url).toBe(200);
		}
	});

	it('links the Markdown twin where its page links', async () => {
		const response = await fetch(`${origin}${basePath}/docs/getting-started/introduction.md`);
		const markdown = await response.text();

		expect(response.status).toBe(200);
		expect(markdown).toContain(`](${basePath}/llms.txt)`);
		expect(markdown).not.toContain('](/llms.txt)');
	});

	it('writes absolute llms.txt links under the prefix', async () => {
		const links = llmsLinks(await (await fetch(`${origin}${basePath}/llms.txt`)).text());

		expect(links.length).toBeGreaterThan(0);
		for (const link of links) {
			expect(link.startsWith(`${origin}${basePath}/`), link).toBe(true);
			expect((await fetch(link)).status, link).toBe(200);
		}
	});
});
