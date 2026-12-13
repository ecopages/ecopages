import fs from 'node:fs';
import os from 'node:os';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { ErrorPageRenderer } from '../route-renderer/error-pages/error-page-renderer.ts';
import { SemanticErrorPageExporter } from '../route-renderer/error-pages/semantic-error-page-exporter.ts';
import { StaticOutputWriter, type StaticPageArtifact } from './static-output-writer.ts';

describe('StaticOutputWriter output collisions', () => {
	let root: string;
	let writer: StaticOutputWriter;

	const createWriter = (robotsTxt?: EcoPagesAppConfig['robotsTxt']) =>
		new StaticOutputWriter({
			rootDir: root,
			distDir: 'dist',
			basePath: '',
			robotsTxt,
			absolutePaths: { distDir: exportDir(), publicDir: path.join(root, 'src', 'public') },
		} as unknown as EcoPagesAppConfig);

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
		vi.restoreAllMocks();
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

	it('fails naming both when a custom error page would replace a public 404.html', async () => {
		fs.writeFileSync(path.join(root, 'src', 'public', '404.html'), 'public 404');

		await expect(
			writer.writeArtifact({
				pathname: '/404',
				outputFile: '/404.html',
				source: '/src/pages/404.tsx',
				createContents: async () => '<html>Custom 404</html>',
			}),
		).rejects.toThrow(
			`${path.join(root, 'src', 'public', '404.html')} and /src/pages/404.tsx both write 404.html.`,
		);
		expect(fs.existsSync(path.join(exportDir(), '404.html'))).toBe(false);
	});

	it('fails naming both when a Page and the robotsTxt setting both write robots.txt', async () => {
		await writer.writeArtifact(
			page({ pathname: '/robots.txt', claimsFileExtension: true, source: '/src/pages/robots.txt.tsx' }),
		);

		expect(() => writer.writeRobotsTxt()).toThrow(
			'/src/pages/robots.txt.tsx and the robotsTxt setting both write robots.txt.',
		);
		expect(fs.readFileSync(path.join(exportDir(), 'robots.txt'), 'utf8')).toBe('<html>Guide</html>');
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
		await writer.writeArtifact(page());
		writer.writeRobotsTxt();
		writer.writeSitemap(['https://example.test/guide/'], { enabled: true });

		expect(fs.existsSync(path.join(exportDir(), 'guide', 'index.html'))).toBe(true);
		expect(fs.existsSync(path.join(exportDir(), 'sitemap.xml'))).toBe(true);
	});

	describe('robots.txt', () => {
		it('writes the default robots.txt when the config sets none and public/ has none', () => {
			createWriter(undefined).writeRobotsTxt();

			expect(fs.readFileSync(path.join(exportDir(), 'robots.txt'), 'utf8')).toBe('user-agent: *\n\n');
		});

		it('keeps a public robots.txt in place of the default one', () => {
			fs.writeFileSync(path.join(root, 'src', 'public', 'robots.txt'), 'public robots');

			createWriter(undefined).writeRobotsTxt();

			expect(fs.existsSync(path.join(exportDir(), 'robots.txt'))).toBe(false);
		});

		it('keeps a robots.txt Page in place of the default one', async () => {
			const defaultWriter = createWriter(undefined);
			defaultWriter.beginExport();
			await defaultWriter.writeArtifact(
				page({
					pathname: '/robots.txt',
					claimsFileExtension: true,
					source: '/src/pages/robots.txt.tsx',
					createContents: async () => 'user-agent: Page',
				}),
			);

			defaultWriter.writeRobotsTxt();

			expect(fs.readFileSync(path.join(exportDir(), 'robots.txt'), 'utf8')).toBe('user-agent: Page');
		});

		it("keeps an app.static('/robots.txt') route in place of the default one", async () => {
			const defaultWriter = createWriter(undefined);
			defaultWriter.beginExport();
			await defaultWriter.writeArtifact(
				page({
					pathname: '/robots.txt',
					claimsFileExtension: true,
					source: "app.static('/robots.txt')",
					createContents: async () => 'user-agent: route',
				}),
			);

			defaultWriter.writeRobotsTxt();

			expect(fs.readFileSync(path.join(exportDir(), 'robots.txt'), 'utf8')).toBe('user-agent: route');
		});

		it('fails naming both when the config sets robotsTxt and an explicit route writes robots.txt', async () => {
			await writer.writeArtifact(
				page({
					pathname: '/robots.txt',
					claimsFileExtension: true,
					source: "app.static('/robots.txt')",
				}),
			);

			expect(() => writer.writeRobotsTxt()).toThrow(
				"app.static('/robots.txt') and the robotsTxt setting both write robots.txt.",
			);
		});

		it('fails naming both when the config sets robotsTxt and public/ has a robots.txt', () => {
			fs.writeFileSync(path.join(root, 'src', 'public', 'robots.txt'), 'public robots');

			expect(() => createWriter({ preferences: { '*': ['/admin'] } }).writeRobotsTxt()).toThrow(
				`${path.join(root, 'src', 'public', 'robots.txt')} and the robotsTxt setting both write robots.txt.`,
			);
			expect(fs.existsSync(path.join(exportDir(), 'robots.txt'))).toBe(false);
		});
	});

	describe('sitemap', () => {
		it('fails naming both when public/ has the sitemap file', () => {
			fs.writeFileSync(path.join(root, 'src', 'public', 'sitemap.xml'), 'public sitemap');

			expect(() => writer.writeSitemap(['https://example.test/'], { enabled: true })).toThrow(
				`${path.join(root, 'src', 'public', 'sitemap.xml')} and the sitemap both write sitemap.xml.`,
			);
			expect(fs.existsSync(path.join(exportDir(), 'sitemap.xml'))).toBe(false);
		});

		it('fails naming both when public/ has the file sitemap.fileName names', () => {
			fs.mkdirSync(path.join(root, 'src', 'public', 'seo'), { recursive: true });
			fs.writeFileSync(path.join(root, 'src', 'public', 'seo', 'map.xml'), 'public sitemap');

			expect(() =>
				writer.writeSitemap(['https://example.test/'], { enabled: true, fileName: 'seo/map.xml' }),
			).toThrow(/seo\/map\.xml and the sitemap both write seo\/map\.xml\./u);
		});
	});

	describe('semantic error pages', () => {
		const exportErrorPages = async (
			errorPageLoaders: ConstructorParameters<typeof ErrorPageRenderer>[0]['errorPageLoaders'],
		) => {
			const appConfig = {
				rootDir: root,
				baseUrl: 'http://localhost:3000',
				absolutePaths: { distDir: exportDir(), publicDir: path.join(root, 'src', 'public') },
			} as unknown as EcoPagesAppConfig;
			const errorPageRenderer = new ErrorPageRenderer({ appConfig, errorPageLoaders });
			await new SemanticErrorPageExporter({
				errorPageRenderer,
				writeArtifact: async (artifact) =>
					await writer.writeArtifact({ ...artifact, outputFile: `${artifact.pathname}.html` }),
			}).export(new Set());
		};

		it.each(['404', '500'])('leaves a public %s.html in place of the built-in default', async (status) => {
			fs.writeFileSync(path.join(root, 'src', 'public', `${status}.html`), `public ${status}`);

			await exportErrorPages({});

			expect(fs.existsSync(path.join(exportDir(), `${status}.html`))).toBe(false);
			expect(fs.existsSync(path.join(exportDir(), '403.html'))).toBe(true);
		});

		it.each([
			['404', 'notFound'],
			['500', 'serverError'],
		] as const)('fails naming both when a custom %s page and a public file exist', async (status, kind) => {
			vi.spyOn(ErrorPageRenderer.prototype, 'render').mockResolvedValue({ body: '<html>custom</html>' });
			fs.writeFileSync(path.join(root, 'src', 'public', `${status}.html`), `public ${status}`);
			const loader = Object.assign(async () => ({ default: () => null }) as never, {
				filePath: `/src/views/${status}.tsx`,
			});

			await expect(exportErrorPages({ [kind]: loader })).rejects.toThrow(
				`${path.join(root, 'src', 'public', `${status}.html`)} and /src/views/${status}.tsx both write ${status}.html.`,
			);
		});
	});
});
