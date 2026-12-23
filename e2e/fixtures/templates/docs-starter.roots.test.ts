import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { copyFixtureApp } from '../../../packages/core/__fixtures__/app/copy-fixture-app.ts';
import { miniSearchProvider } from '../../../packages/docs-kit/src/search/minisearch.ts';
import { stopProcessTree } from '../../utils/process-tree.ts';
import { reservePort, spawnServer, waitForServedOrigin, type ServerProcess } from '../../utils/server-process.ts';

/** The origin the builds name. Only the files they write are read, so nothing serves it. */
const origin = 'https://docs.example.test';

const cliPath = fileURLToPath(new URL('../../../packages/ecopages/bin/cli.js', import.meta.url));
const templateDir = fileURLToPath(new URL('../../../templates/docs-starter', import.meta.url));

/**
 * A copy of the docs starter with `root` set in its docs config, its two docs route files moved under the root, and
 * its header link pointed at the first page there.
 *
 * @param prefix - The root as a path prefix: `''` for `/`, `/wiki` for `/wiki`.
 */
function copyAtRoot(root: string, prefix: string): string {
	const appDir = copyFixtureApp(templateDir);
	const configPath = path.join(appDir, 'src', 'docs.config.ts');
	const config = readFileSync(configPath, 'utf8')
		.replace('defineDocs({', `defineDocs({\n\troot: '${root}',`)
		.replace("href: '/docs/getting-started/introduction'", `href: '${prefix}/getting-started/introduction'`);
	writeFileSync(configPath, config);
	const pages = path.join(appDir, 'src', 'pages');
	mkdirSync(path.join(pages, prefix), { recursive: true });
	for (const route of ['[...slug]', '[...slug].md.file.ts']) {
		renameSync(path.join(pages, 'docs', route), path.join(pages, prefix, route));
	}
	rmSync(path.join(pages, 'docs'), { recursive: true, force: true });
	return appDir;
}

/** Builds `appDir` for `origin`, the `baseUrl` its absolute links name. */
function build(appDir: string, origin: string): void {
	const built = spawnSync(process.execPath, [cliPath, 'build', '--runtime', 'node'], {
		cwd: appDir,
		env: { ...process.env, VITEST: '', NODE_ENV: 'production', ECOPAGES_BASE_URL: origin },
		encoding: 'utf8',
		timeout: 240_000,
	});
	expect(built.status, `${built.stdout}\n${built.stderr}`).toBe(0);
}

/** The docs starter's Site Paths under a root, keyed by what each is. */
function pathsUnder(prefix: string) {
	return {
		page: `${prefix}/getting-started/introduction/`,
		twin: `${prefix}/getting-started/introduction.md`,
		landing: `${prefix}/guides/`,
		landingTwin: `${prefix}/guides.md`,
		generated: `${prefix}/getting-started/`,
		generatedTwin: `${prefix}/getting-started.md`,
	};
}

describe.each([
	{ root: '/wiki', prefix: '/wiki' },
	{ root: '/', prefix: '' },
])('the docs starter with the docs root $root', ({ root, prefix }) => {
	let appDir: string;
	let clientDir: string;
	const paths = pathsUnder(prefix);
	const read = (file: string) => readFileSync(path.join(clientDir, file), 'utf8');

	beforeAll(async () => {
		appDir = copyAtRoot(root, prefix);
		build(appDir, origin);
		clientDir = path.join(appDir, 'dist', 'client');
	}, 300_000);

	afterAll(() => {
		if (appDir) rmSync(appDir, { recursive: true, force: true });
	});

	it('writes each page, landing page and twin under the root, and nothing under /docs', () => {
		for (const file of [`${paths.page}index.html`, `${paths.landing}index.html`, paths.twin, paths.landingTwin]) {
			expect(existsSync(path.join(clientDir, file)), file).toBe(true);
		}
		expect(existsSync(path.join(clientDir, 'docs'))).toBe(false);
		expect(read(paths.twin)).not.toContain('<html');
	});

	it('links the twin, the breadcrumb and the sidebar under the root from a page', () => {
		const html = read(`${paths.page}index.html`);

		expect(html).toContain(`<link rel="alternate" type="text/markdown" href="${origin}${paths.twin}"`);
		expect(html).toContain(`<link rel="canonical" href="${origin}${paths.page}"`);
		expect(html).toContain(`href="${paths.landing}"`);
		expect(html).not.toMatch(/href="\/docs\//u);
	});

	it('lists the twins under the root in llms.txt, which stays at the site root', () => {
		const llms = read('llms.txt');

		expect(llms).toContain(`(${origin}${paths.twin})`);
		expect(llms).toContain(`(${origin}${paths.landingTwin})`);
		expect(llms).not.toContain(`${origin}/docs/`);
	});

	it('links search results under the root', () => {
		const hits = miniSearchProvider.load(read('search-index.json')).search('Start a project');

		expect(hits.length).toBeGreaterThan(0);
		for (const hit of hits) expect(hit.url.startsWith(`${prefix}/`), hit.url).toBe(true);
		expect(hits[0]!.url).toBe(paths.page);
	});

	it('generates the landing page of a section without index.mdx under the root, with its twin, llms.txt line, search record and sitemap entry', () => {
		const html = read(`${paths.generated}index.html`);

		expect(html).toContain('<h1>Getting Started</h1>');
		expect(html).toContain(`<a href="${paths.page}">Introduction</a>`);
		expect(html).toContain(`<link rel="canonical" href="${origin}${paths.generated}"`);
		expect(html).toContain(`<link rel="alternate" type="text/markdown" href="${origin}${paths.generatedTwin}"`);
		expect(read(paths.generatedTwin)).toContain(`- [Introduction](${origin}${paths.twin}): `);
		expect(read('llms.txt')).toContain(
			`- [Getting Started](${origin}${paths.generatedTwin})\n- [Introduction](${origin}${paths.twin})`,
		);
		expect(read('sitemap.xml')).toContain(`<loc>${origin}${paths.generated}</loc>`);
		expect(miniSearchProvider.load(read('search-index.json')).search('Getting Started')[0]!.url).toBe(
			paths.generated,
		);
	});

	it('points /404.md at the first page twin under the root', () => {
		expect(read('404.md')).toContain(`- [Documentation index](${origin}${paths.twin}): start at`);
	});

	it('keeps the home page and the error pages their own', () => {
		expect(read('index.html')).toContain('home-hero');
		expect(read('404.html')).toContain('Page Not Found');
	});
});

describe('the docs starter with the docs root / under ecopages dev', () => {
	let appDir: string;
	let base: string;
	let server: ServerProcess | undefined;
	const markdown = { Accept: 'text/markdown' };

	beforeAll(async () => {
		appDir = copyAtRoot('/', '');
		const port = await reservePort();
		server = spawnServer(process.execPath, [cliPath, 'dev', '--runtime', 'node', '--port', String(port)], {
			cwd: appDir,
			env: { ...process.env, VITEST: '', ECOPAGES_BASE_URL: '', ECOPAGES_HOSTNAME: '127.0.0.1' },
		});
		base = await waitForServedOrigin(server, { timeoutMs: 120_000 });
	}, 180_000);

	afterAll(async () => {
		if (server) await stopProcessTree(server.child);
		if (appDir) rmSync(appDir, { recursive: true, force: true });
	});

	it('answers the home page, the error page and the root files from their own routes, not the docs catch-all', async () => {
		const home = await fetch(`${base}/`);
		const notFoundTwin = await fetch(`${base}/404.md`);
		const llms = await fetch(`${base}/llms.txt`);
		const index = await fetch(`${base}/search-index.json`);

		expect([home.status, notFoundTwin.status, llms.status, index.status]).toEqual([200, 200, 200, 200]);
		expect(await home.text()).toContain('home-hero');
		expect(await notFoundTwin.text()).toContain('# Page not found');
		expect(await llms.text()).toContain(`(${base}/getting-started/introduction.md)`);
		expect(miniSearchProvider.load(await index.text()).search('Start a project')[0]!.url).toBe(
			'/getting-started/introduction/',
		);
	});

	it('serves a docs page, a landing page and their twins at the site root, and negotiates the twin', async () => {
		const page = await fetch(`${base}/getting-started/introduction`);
		const landing = await fetch(`${base}/guides`);
		const twin = await fetch(`${base}/guides.md`);
		const negotiated = await fetch(`${base}/getting-started/introduction`, { headers: markdown });

		expect([page.status, landing.status, twin.status, negotiated.status]).toEqual([200, 200, 200, 200]);
		expect(await page.text()).toContain('<html');
		expect(await twin.text()).not.toContain('<html');
		expect(negotiated.headers.get('content-type')).toContain('text/markdown');
		const home = await fetch(`${base}/`, { headers: markdown });
		expect(home.headers.get('content-type')).toContain('text/markdown');
		expect(await home.text()).toMatch(/^# Docs starter\n/u);
	});

	it('answers a section without index.mdx with its generated landing page, and its twin', async () => {
		const unslashed = await fetch(`${base}/getting-started?from=nav`, { redirect: 'manual' });
		const generated = await fetch(`${base}/getting-started/`);
		const twin = await fetch(`${base}/getting-started.md`);

		expect([unslashed.status, unslashed.headers.get('location')]).toEqual([308, '/getting-started/?from=nav']);
		expect([generated.status, twin.status]).toEqual([200, 200]);
		expect(await generated.text()).toContain('<h1>Getting Started</h1>');
		expect(await twin.text()).toContain(`- [Introduction](${base}/getting-started/introduction.md): `);
	});

	it('answers a path no entry has with the not-found page, or its twin for an agent', async () => {
		const missing = await fetch(`${base}/no/such/page`);
		const missingTwin = await fetch(`${base}/no/such/page.md`);
		const negotiated = await fetch(`${base}/no/such/page`, { headers: markdown });

		expect([missing.status, missingTwin.status, negotiated.status]).toEqual([404, 404, 404]);
		expect(await missing.text()).toContain('Page Not Found');
		expect(await negotiated.text()).toContain('# Page not found');
	});
});
