import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { recordHashedBrowserAsset } from '../../../assets/hashed-browser-asset.ts';
import { serveDistFile, type ServeDistFileOptions } from './dist-file-handler.ts';

/** Serves `request` from an output served at the origin root, where its pathname is its Site Path. */
function serveAtRoot(request: Request, options: ServeDistFileOptions): Promise<Response> {
	return serveDistFile(request, new URL(request.url).pathname, options);
}

const tempRoots: string[] = [];

function createDist(): string {
	const root = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-dist-handler-')));
	tempRoots.push(root);
	const distDir = path.join(root, 'dist');
	fs.mkdirSync(distDir, { recursive: true });
	return distDir;
}

afterEach(() => {
	for (const root of tempRoots.splice(0)) {
		fs.rmSync(root, { recursive: true, force: true });
	}
});

describe('serveDistFile', () => {
	it('serves the file its Site Path names, whatever prefix the public URL carries', async () => {
		const distDir = fs.mkdtempSync(path.join(os.tmpdir(), 'eco-dist-site-path-'));
		try {
			fs.writeFileSync(path.join(distDir, 'about.html'), '<p>about</p>');
			const response = await serveDistFile(new Request('http://localhost/sub/about'), '/about', {
				distDir,
				watchMode: false,
				resolveExportedPages: true,
			});
			expect(response.status).toBe(200);
			expect(await response.text()).toBe('<p>about</p>');
		} finally {
			fs.rmSync(distDir, { recursive: true, force: true });
		}
	});

	it('serves an exported page by its extensionless route and directory index', async () => {
		const distDir = createDist();
		fs.mkdirSync(path.join(distDir, 'release.notes'), { recursive: true });
		fs.writeFileSync(path.join(distDir, 'release.notes', 'index.html'), '<h1>Notes</h1>');
		fs.writeFileSync(path.join(distDir, 'privacy.html'), '<h1>Privacy</h1>');

		const privacy = await serveAtRoot(new Request('http://localhost/privacy'), {
			distDir,
			watchMode: false,
			resolveExportedPages: true,
		});
		const notes = await serveAtRoot(new Request('http://localhost/release.notes/'), {
			distDir,
			watchMode: false,
			resolveExportedPages: true,
		});

		expect([privacy.status, await privacy.text()]).toEqual([200, '<h1>Privacy</h1>']);
		expect([notes.status, await notes.text()]).toEqual([200, '<h1>Notes</h1>']);
	});

	it.each([
		{ request: '/docs/intro?x=1', location: '/docs/intro/?x=1', layout: 'directory' },
		{ request: '/blog/', location: '/blog', layout: 'file' },
		{ request: '//docs/intro?x=1', location: '/docs/intro/?x=1', layout: 'directory' },
	])(
		'redirects $request to the spelling its exported $layout file answers, as a static host does',
		async ({ request, location }) => {
			const distDir = createDist();
			fs.mkdirSync(path.join(distDir, 'docs', 'intro'), { recursive: true });
			fs.writeFileSync(path.join(distDir, 'docs', 'intro', 'index.html'), '<h1>Intro</h1>');
			fs.writeFileSync(path.join(distDir, 'blog.html'), '<h1>Blog</h1>');
			fs.writeFileSync(path.join(distDir, 'index.html'), '<h1>Home</h1>');
			fs.writeFileSync(path.join(distDir, 'llms.txt'), 'llms');
			const options = { distDir, watchMode: false, resolveExportedPages: true };

			const response = await serveAtRoot(new Request(`http://localhost${request}`), options);

			expect([response.status, response.headers.get('Location')]).toEqual([308, location]);
			for (const served of ['/', '/docs/intro/', '/blog', '/llms.txt']) {
				expect((await serveAtRoot(new Request(`http://localhost${served}`), options)).status, served).toBe(200);
			}
		},
	);

	it.each([
		{ url: 'http://localhost/site//guide/', site: '//guide/' },
		{ url: 'http://localhost/site/guide//', site: '/guide//' },
		{ url: 'http://localhost/site/guide', site: '/guide' },
	])('redirects $url to the one canonical path of the exported Page, Base Path included', async ({ url, site }) => {
		const distDir = createDist();
		fs.mkdirSync(path.join(distDir, 'guide'), { recursive: true });
		fs.writeFileSync(path.join(distDir, 'guide', 'index.html'), '<h1>Guide</h1>');

		const response = await serveDistFile(new Request(`${url}?x=1`), site, {
			distDir,
			watchMode: false,
			resolveExportedPages: true,
		});

		expect([response.status, response.headers.get('Location')]).toEqual([308, '/site/guide/?x=1']);
	});

	it('prefers the generated Page of a path over a public file of the same name, and keeps the file at its own URL', async () => {
		const distDir = createDist();
		fs.mkdirSync(path.join(distDir, 'guide'), { recursive: true });
		fs.writeFileSync(path.join(distDir, 'guide', 'index.html'), '<h1>Page</h1>');
		fs.writeFileSync(path.join(distDir, 'guide.html'), '<h1>Public file</h1>');
		const options = { distDir, watchMode: false, resolveExportedPages: true };

		const bare = await serveAtRoot(new Request('http://localhost/guide'), options);
		const page = await serveAtRoot(new Request('http://localhost/guide/'), options);
		const file = await serveAtRoot(new Request('http://localhost/guide.html'), options);

		expect([bare.status, bare.headers.get('Location')]).toEqual([308, '/guide/']);
		expect([page.status, await page.text()]).toEqual([200, '<h1>Page</h1>']);
		expect([file.status, await file.text()]).toEqual([200, '<h1>Public file</h1>']);
	});

	it('serves the directory index of a slashed path before a file of the same name beside it', async () => {
		const distDir = createDist();
		fs.writeFileSync(path.join(distDir, 'index.html'), '<h1>Home</h1>');
		fs.mkdirSync(path.join(distDir, 'index'), { recursive: true });
		fs.writeFileSync(path.join(distDir, 'index', 'index.html'), '<h1>Index page</h1>');
		const options = { distDir, watchMode: false, resolveExportedPages: true };

		const page = await serveAtRoot(new Request('http://localhost/index/'), options);
		const home = await serveAtRoot(new Request('http://localhost/'), options);

		expect([page.status, await page.text()]).toEqual([200, '<h1>Index page</h1>']);
		expect([home.status, await home.text()]).toEqual([200, '<h1>Home</h1>']);
	});

	it('answers a path ending in index with no Page of its own with a 404, never with the directory index beside it', async () => {
		const distDir = createDist();
		fs.writeFileSync(path.join(distDir, 'index.html'), '<h1>Home</h1>');
		fs.mkdirSync(path.join(distDir, 'docs'), { recursive: true });
		fs.writeFileSync(path.join(distDir, 'docs', 'index.html'), '<h1>Docs</h1>');
		const options = { distDir, watchMode: false, resolveExportedPages: true };

		for (const pathname of ['/index', '/index/', '/docs/index', '/docs/index/']) {
			const response = await serveAtRoot(new Request(`http://localhost${pathname}`), options);
			expect(response.status, pathname).toBe(404);
		}
		expect((await serveAtRoot(new Request('http://localhost/index.html'), options)).status).toBe(200);
		expect((await serveAtRoot(new Request('http://localhost/docs/'), options)).status).toBe(200);
	});

	it('negotiates gzip and conditional responses with the shared file cache policy', async () => {
		const distDir = createDist();
		const source = Buffer.from('export const page = true;');
		const assetPath = path.join(distDir, 'assets', 'site-navigation.js');
		fs.mkdirSync(path.dirname(assetPath), { recursive: true });
		fs.writeFileSync(assetPath, source);
		fs.writeFileSync(`${assetPath}.gz`, gzipSync(source));
		const hashedPath = path.join(distDir, 'assets', 'pages__home-DlXqs-Dv.js');
		fs.writeFileSync(hashedPath, source);
		recordHashedBrowserAsset(hashedPath);

		const plain = await serveAtRoot(new Request('http://localhost/assets/site-navigation.js'), {
			distDir,
			watchMode: false,
		});
		const compressed = await serveAtRoot(
			new Request('http://localhost/assets/site-navigation.js', { headers: { 'Accept-Encoding': 'gzip' } }),
			{ distDir, watchMode: false },
		);
		const gzipExcluded = await serveAtRoot(
			new Request('http://localhost/assets/site-navigation.js', {
				headers: { 'Accept-Encoding': 'gzip;q=0, *;q=1' },
			}),
			{ distDir, watchMode: false },
		);
		const notModified = await serveAtRoot(
			new Request('http://localhost/assets/site-navigation.js', {
				headers: { 'Accept-Encoding': 'gzip', 'If-None-Match': compressed.headers.get('etag') ?? '' },
			}),
			{ distDir, watchMode: false },
		);
		const hashed = await serveAtRoot(new Request('http://localhost/assets/pages__home-DlXqs-Dv.js'), {
			distDir,
			watchMode: false,
		});

		expect(await plain.text()).toBe(source.toString());
		expect(plain.headers.get('content-encoding')).toBeNull();
		expect(compressed.headers.get('content-encoding')).toBe('gzip');
		expect(compressed.headers.get('vary')).toBe('Accept-Encoding');
		expect(compressed.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
		expect(gzipExcluded.headers.get('content-encoding')).toBeNull();
		expect(gzipExcluded.headers.get('vary')).toBe('Accept-Encoding');
		expect(notModified.status).toBe(304);
		expect(notModified.headers.get('content-encoding')).toBe('gzip');
		expect(hashed.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
	});

	it('keeps watch-mode files uncached and does not send their gzip variants', async () => {
		const distDir = createDist();
		const assetPath = path.join(distDir, 'assets', 'app.css');
		fs.mkdirSync(path.dirname(assetPath), { recursive: true });
		fs.writeFileSync(assetPath, 'body { color: tomato; }');
		fs.writeFileSync(`${assetPath}.gz`, gzipSync('body { color: tomato; }'));

		const response = await serveAtRoot(
			new Request('http://localhost/assets/app.css', { headers: { 'Accept-Encoding': 'gzip' } }),
			{ distDir, watchMode: true },
		);

		expect(response.headers.get('cache-control')).toBe('no-cache');
		expect(response.headers.get('content-encoding')).toBeNull();
		expect(response.headers.get('vary')).toBeNull();
	});

	it('revalidates HTML even when the build recorded its path as hashed', async () => {
		const distDir = createDist();
		const htmlPath = path.join(distDir, 'privacy.html');
		fs.writeFileSync(htmlPath, '<h1>Privacy</h1>');
		recordHashedBrowserAsset(htmlPath);

		const response = await serveAtRoot(new Request('http://localhost/privacy.html'), {
			distDir,
			watchMode: false,
		});
		const notModified = await serveAtRoot(
			new Request('http://localhost/privacy.html', {
				headers: { 'If-None-Match': response.headers.get('etag') ?? '' },
			}),
			{ distDir, watchMode: false },
		);

		expect(response.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
		expect(response.headers.get('cache-control')).not.toContain('immutable');
		expect(notModified.status).toBe(304);
	});

	it('returns a bodyless HEAD response with the GET representation headers', async () => {
		const distDir = createDist();
		fs.writeFileSync(path.join(distDir, 'index.html'), '<h1>Home</h1>');

		const response = await serveAtRoot(new Request('http://localhost/', { method: 'HEAD' }), {
			distDir,
			watchMode: false,
			resolveExportedPages: true,
		});

		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toContain('text/html');
		expect(await response.text()).toBe('');
	});

	it('rejects unsupported methods before looking up the file', async () => {
		const distDir = createDist();
		const response = await serveAtRoot(new Request('http://localhost/assets/app.js', { method: 'POST' }), {
			distDir,
			watchMode: false,
		});

		expect(response.status).toBe(405);
		expect(response.headers.get('allow')).toBe('GET, HEAD');
	});

	it('rejects malformed encodings and traversal outside the output directory', async () => {
		const distDir = createDist();
		const malformed = await serveAtRoot(new Request('http://localhost/%E0%A4%A.js'), {
			distDir,
			watchMode: false,
		});
		fs.writeFileSync(path.join(distDir, '..', 'secret.txt'), 'secret');
		const traversal = await serveAtRoot(new Request('http://localhost/%2e%2e%2fsecret.txt'), {
			distDir,
			watchMode: false,
		});

		expect(malformed.status).toBe(400);
		expect(traversal.status).toBe(404);
		expect(await traversal.text()).not.toContain('secret');
	});

	it('serves a percent-encoded file name, but never a path an encoded separator spells', async () => {
		const distDir = createDist();
		fs.mkdirSync(path.join(distDir, 'docs', 'core'), { recursive: true });
		fs.writeFileSync(path.join(distDir, 'docs', 'core', 'routing.md'), '# Routing');
		const serve = (pathname: string) =>
			serveAtRoot(new Request(`http://localhost${pathname}`), { distDir, watchMode: false });

		expect(await (await serve('/docs/core/%72outing.md')).text()).toBe('# Routing');
		expect((await serve('/docs/core%2Frouting.md')).status).toBe(404);
		expect((await serve('/docs%5Ccore/routing.md')).status).toBe(404);
	});

	it('uses an exported 404 page in preview mode and hides internal build metadata', async () => {
		const distDir = createDist();
		fs.writeFileSync(path.join(distDir, '404.html'), '<h1>Missing</h1>');
		fs.mkdirSync(path.join(distDir, 'assets'), { recursive: true });
		fs.writeFileSync(path.join(distDir, 'assets', '.ecopages-hashed-assets'), 'internal');

		const missing = await serveAtRoot(new Request('http://localhost/missing'), {
			distDir,
			watchMode: false,
			resolveExportedPages: true,
		});
		const metadata = await serveAtRoot(new Request('http://localhost/assets/.ecopages-hashed-assets'), {
			distDir,
			watchMode: false,
		});

		expect([missing.status, await missing.text()]).toEqual([404, '<h1>Missing</h1>']);
		expect(metadata.status).toBe(404);
	});

	it('serves only the client output and rejects symlinks into sibling server output', async () => {
		const outputDir = createDist();
		const distDir = path.join(outputDir, 'client');
		const serverDir = path.join(outputDir, 'server');
		fs.mkdirSync(distDir, { recursive: true });
		fs.mkdirSync(serverDir, { recursive: true });
		fs.writeFileSync(path.join(serverDir, 'app.mjs'), 'internal');
		fs.writeFileSync(path.join(distDir, 'index.html'), '<h1>Home</h1>');
		fs.symlinkSync(
			serverDir,
			path.join(distDir, 'linked-server'),
			process.platform === 'win32' ? 'junction' : 'dir',
		);

		const home = await serveAtRoot(new Request('http://localhost/'), { distDir, watchMode: false });
		for (const pathname of ['/server/app.mjs', '/linked-server/app.mjs', '/%2Eserver/app.mjs']) {
			const response = await serveAtRoot(new Request(`http://localhost${pathname}`), {
				distDir,
				watchMode: false,
			});
			expect(response.status, pathname).toBe(404);
		}
		expect([home.status, await home.text()]).toEqual([200, '<h1>Home</h1>']);
	});

	it('does not serve a 404 page symlink into sibling server output', async () => {
		const outputDir = createDist();
		const distDir = path.join(outputDir, 'client');
		const serverDir = path.join(outputDir, 'server');
		fs.mkdirSync(distDir, { recursive: true });
		fs.mkdirSync(serverDir, { recursive: true });
		fs.writeFileSync(path.join(serverDir, 'app.mjs'), 'private server bundle');
		fs.symlinkSync('../server/app.mjs', path.join(distDir, '404.html'));

		const response = await serveAtRoot(new Request('http://localhost/missing'), { distDir, watchMode: false });

		expect(response.status).toBe(404);
		expect(await response.text()).toBe('404 Not Found');
	});

	it('does not serve a gzip symlink into sibling server output', async () => {
		const outputDir = createDist();
		const distDir = path.join(outputDir, 'client');
		const serverDir = path.join(outputDir, 'server');
		const assetDir = path.join(distDir, 'assets');
		fs.mkdirSync(assetDir, { recursive: true });
		fs.mkdirSync(serverDir, { recursive: true });
		fs.writeFileSync(path.join(assetDir, 'app.js'), 'public browser asset');
		fs.writeFileSync(path.join(serverDir, 'app.mjs'), 'private server bundle');
		fs.symlinkSync('../../server/app.mjs', path.join(assetDir, 'app.js.gz'));

		const response = await serveAtRoot(
			new Request('http://localhost/assets/app.js', { headers: { 'Accept-Encoding': 'gzip' } }),
			{ distDir, watchMode: false },
		);

		expect(response.status).toBe(200);
		expect(response.headers.get('content-encoding')).toBeNull();
		expect(await response.text()).toBe('public browser asset');
	});

	it('lets the runtime route handler provide its rendered 404', async () => {
		const distDir = createDist();
		const notFound = async () =>
			new Response('<h1>Rendered 404</h1>', {
				status: 404,
				headers: { 'Content-Type': 'text/html' },
			});
		const response = await serveAtRoot(new Request('http://localhost/missing'), {
			distDir,
			watchMode: true,
			staticFilesOnly: true,
			notFound,
		});
		const methodNotAllowed = await serveAtRoot(new Request('http://localhost/missing', { method: 'POST' }), {
			distDir,
			watchMode: true,
			staticFilesOnly: true,
			notFound,
		});
		const headNotFound = await serveAtRoot(new Request('http://localhost/missing.css', { method: 'HEAD' }), {
			distDir,
			watchMode: true,
			staticFilesOnly: true,
			notFound,
		});

		assert.equal(response.status, 404);
		expect(await response.text()).toBe('<h1>Rendered 404</h1>');
		expect(methodNotAllowed.status).toBe(405);
		expect(headNotFound.status).toBe(404);
		expect(await headNotFound.text()).toBe('');
	});
});
