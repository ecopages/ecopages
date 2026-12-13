import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BASE_PATH_ENV } from '../../../packages/core/src/utils/base-path.ts';
import { startStaticExport, type StaticExport } from '../../utils/static-export.ts';

/** Every root-relative `src`, `href` and CSS `url()` in `text`, the URLs a browser would request from it. */
function referencedPaths(text: string): string[] {
	const attributes = [...text.matchAll(/\s(?:src|href)="(\/[^"/][^"]*)"/gu)].map((match) => match[1]!);
	const cssUrls = [...text.matchAll(/url\("?(\/[^")]+)"?\)/gu)].map((match) => match[1]!);
	return [...attributes, ...cssUrls];
}

describe("An app hosted under basePath '/sub'", () => {
	let site: StaticExport;

	beforeAll(async () => {
		vi.stubEnv(BASE_PATH_ENV, '');
		site = await startStaticExport(import.meta.dirname);
	});

	afterAll(async () => {
		await site?.stop();
		vi.unstubAllEnvs();
	});

	it('writes the export without the prefix, for a host that maps /sub to it', () => {
		expect(existsSync(path.join(site.clientDir, 'index.html'))).toBe(true);
		expect(existsSync(path.join(site.clientDir, 'about/index.html'))).toBe(true);
		expect(existsSync(path.join(site.clientDir, 'about.html'))).toBe(false);
		expect(existsSync(path.join(site.clientDir, '404.html'))).toBe(true);
		expect(existsSync(path.join(site.clientDir, 'sub'))).toBe(false);
	});

	it('emits only URLs under the prefix, and each one is served by preview', async () => {
		const seen = new Set<string>();
		const queue = ['/sub/', '/sub/about/', '/sub/plain/'];
		while (queue.length > 0) {
			const url = queue.shift()!;
			if (seen.has(url)) continue;
			seen.add(url);
			const response = await fetch(`${site.origin}${url}`);
			expect(response.status, url).toBe(200);
			const type = response.headers.get('Content-Type') ?? '';
			if (!/text\/(?:html|css)|javascript/u.test(type)) continue;
			const body = await response.text();
			for (const referenced of referencedPaths(body)) {
				expect(referenced, `${referenced} in ${url}`).toMatch(/^\/sub\//u);
				expect(referenced, `${referenced} in ${url}`).not.toMatch(/^\/sub\/sub\//u);
				queue.push(referenced);
			}
		}
		expect([...seen].some((url) => url.endsWith('.css'))).toBe(true);
		expect([...seen].some((url) => url.endsWith('.js'))).toBe(true);
		expect([...seen]).toContain('/sub/images/logo.svg');
	});

	it('writes no URL in any emitted text file that misses the prefix or carries it twice', () => {
		const textFiles = readdirSync(site.clientDir, { recursive: true, encoding: 'utf8' }).filter((file) =>
			/\.(?:html|css|js|mjs|xml|txt)$/u.test(file),
		);
		expect(textFiles.some((file) => file.endsWith('.js'))).toBe(true);
		for (const file of textFiles) {
			const text = readFileSync(path.join(site.clientDir, file), 'utf8');
			expect(text, file).not.toContain('/sub/sub/');
			expect(text, file).not.toMatch(/["'(]\/assets\//u);
		}
	});

	it('applies header rules by Site Path in preview', async () => {
		const css = (await fetch(`${site.origin}/sub/`).then((response) => response.text())).match(
			/href="(\/sub\/assets\/[^"]+\.css)"/u,
		)?.[1];
		expect(css).toBeDefined();
		expect((await fetch(`${site.origin}${css}`)).headers.get('X-Site-Asset')).toBe('yes');
	});

	it('redirects the bare prefix to its trailing slash and answers outside it with a plain 404', async () => {
		const bare = await fetch(`${site.origin}/sub?x=1`, { redirect: 'manual' });
		expect(bare.status).toBe(308);
		expect(bare.headers.get('Location')).toBe('/sub/?x=1');

		for (const outside of ['/', '/about', '/subway']) {
			const response = await fetch(`${site.origin}${outside}`);
			expect(response.status, outside).toBe(404);
			expect(await response.text()).toBe('Not Found');
		}
	});

	it('redirects a Page spelled without its trailing slash to its page path in preview', async () => {
		for (const [from, to] of [
			['/sub/about?x=1', '/sub/about/?x=1'],
			['/sub/plain', '/sub/plain/'],
		]) {
			const response = await fetch(`${site.origin}${from}`, { redirect: 'manual' });
			expect([response.status, response.headers.get('Location')], from).toEqual([308, to]);
		}
	});

	it("renders the app's 404 page for a missing path inside the prefix", async () => {
		const response = await fetch(`${site.origin}/sub/missing`);
		expect(response.status).toBe(404);
		expect(await response.text()).toContain('404 - Page Not Found');
	});

	it('lists sitemap locations and robots rules under the prefix', () => {
		const sitemap = readFileSync(path.join(site.clientDir, 'sitemap.xml'), 'utf8');
		expect(sitemap).toContain('/sub/about/</loc>');
		expect(sitemap).not.toMatch(/<loc>[^<]*\/\/about<\/loc>|<loc>https?:\/\/[^/]+\/about<\/loc>/u);
		expect(readFileSync(path.join(site.clientDir, 'robots.txt'), 'utf8')).toContain('disallow: /sub/private');
	});
});
