import fs from 'node:fs';
import os from 'node:os';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { StaticOutputWriter, type StaticPageArtifact } from './static-output-writer.ts';

describe('StaticOutputWriter output collisions', () => {
	let root: string;
	let writer: StaticOutputWriter;

	const exportDir = () => path.join(root, 'dist', 'client');
	const page = (overrides: Partial<StaticPageArtifact> = {}): StaticPageArtifact => ({
		pathname: '/guide',
		source: '/src/pages/guide.tsx',
		createContents: async () => '<html>Guide</html>',
		...overrides,
	});

	beforeEach(() => {
		root = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), 'ecopages-output-writer-')));
		fs.mkdirSync(path.join(root, 'src', 'public'), { recursive: true });
		writer = new StaticOutputWriter({
			rootDir: root,
			distDir: 'dist',
			basePath: '',
			robotsTxt: { preferences: { '*': ['/admin'] } },
			absolutePaths: { distDir: exportDir(), publicDir: path.join(root, 'src', 'public') },
		} as unknown as EcoPagesAppConfig);
		writer.beginExport();
	});

	afterEach(() => {
		fs.rmSync(root, { recursive: true, force: true });
	});

	it('fails naming both when a Page would replace a public file', async () => {
		fs.mkdirSync(path.join(root, 'src', 'public', 'guide'), { recursive: true });
		fs.writeFileSync(path.join(root, 'src', 'public', 'guide', 'index.html'), 'public guide');

		await expect(writer.writeArtifact(page())).rejects.toThrow(
			`${path.join(root, 'src', 'public', 'guide', 'index.html')} and /src/pages/guide.tsx both write guide/index.html.`,
		);
		expect(fs.existsSync(path.join(exportDir(), 'guide', 'index.html'))).toBe(false);
	});

	it('fails naming both when an explicit route would replace a public file', async () => {
		fs.writeFileSync(path.join(root, 'src', 'public', 'feed.xml'), 'public feed');

		await expect(
			writer.writeArtifact(
				page({ pathname: '/feed.xml', claimsFileExtension: true, source: "app.static('/feed.xml')" }),
			),
		).rejects.toThrow(/feed\.xml and app\.static\('\/feed\.xml'\) both write feed\.xml\./u);
	});

	it('keeps a public 404.html when a built-in error page, which names no source, stands in for it', async () => {
		fs.writeFileSync(path.join(root, 'src', 'public', '404.html'), 'public 404');

		await writer.writeArtifact({
			pathname: '/404',
			outputFile: '/404.html',
			createContents: async () => '<html>Default 404</html>',
		});

		expect(fs.readFileSync(path.join(exportDir(), '404.html'), 'utf8')).toBe('<html>Default 404</html>');
	});

	it('fails naming both when a Page would replace robots.txt', async () => {
		writer.writeRobotsTxt();

		await expect(
			writer.writeArtifact(
				page({ pathname: '/robots.txt', claimsFileExtension: true, source: '/src/pages/robots.txt.tsx' }),
			),
		).rejects.toThrow('the robotsTxt setting and /src/pages/robots.txt.tsx both write robots.txt.');
		expect(fs.readFileSync(path.join(exportDir(), 'robots.txt'), 'utf8')).toContain('disallow: /admin');
	});

	it('fails naming both when the sitemap would replace a Page', async () => {
		await writer.writeArtifact(
			page({ pathname: '/sitemap.xml', claimsFileExtension: true, source: '/src/pages/sitemap.xml.tsx' }),
		);

		expect(() => writer.writeSitemap(['https://example.test/'], { enabled: true })).toThrow(
			'/src/pages/sitemap.xml.tsx and the sitemap both write sitemap.xml.',
		);
		expect(fs.readFileSync(path.join(exportDir(), 'sitemap.xml'), 'utf8')).toBe('<html>Guide</html>');
	});

	it('writes a Page, robots.txt and the sitemap that share no file', async () => {
		fs.writeFileSync(path.join(root, 'src', 'public', 'logo.svg'), '<svg/>');
		writer.writeRobotsTxt();
		await writer.writeArtifact(page());
		writer.writeSitemap(['https://example.test/guide/'], { enabled: true });

		expect(fs.existsSync(path.join(exportDir(), 'guide', 'index.html'))).toBe(true);
		expect(fs.existsSync(path.join(exportDir(), 'sitemap.xml'))).toBe(true);
	});
});
