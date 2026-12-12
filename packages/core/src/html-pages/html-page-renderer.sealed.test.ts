import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { finalizeServeConfig } from '../config/assembly/finalize-serve-config.ts';
import { AssetFactory } from '../assets/asset-processing-service/asset.factory.ts';
import { LedgerAssetResolver } from '../assets/asset-processing-service/asset-resolver.ts';
import { DependencyResolverService } from '../route-renderer/page-loading/dependency-resolver.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { EcoComponent, HtmlTemplateProps, IntegrationRendererRenderOptions } from '../types/contracts.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import { getBuiltInHtmlShell, reviveHtmlPageModule } from './html-page-module.ts';
import { restorePrebuiltHtmlPageModuleScriptUrls } from './html-page-module-script-state.ts';
import { HtmlPageRenderer } from './html-page-renderer.ts';
import { compileHtmlPage } from './html-page-template.ts';
import { describeStylesheetKinds } from '../plugins/stylesheet-kinds.ts';

vi.mock('rolldown/utils', () => {
	throw new Error('A sealed start loaded the script compiler.');
});
vi.mock('rolldown', () => {
	throw new Error('A sealed start loaded the bundler.');
});
vi.mock('oxc-parser', () => {
	throw new Error('A sealed start loaded the parser.');
});
vi.mock('oxc-resolver', () => {
	throw new Error('A sealed start loaded the resolver.');
});

/**
 * A sealed start renders from what the build recorded: the compiled Page, the asset ledger and the module script
 * URLs. Every compiler, parser and resolver throws on import here, so loading one fails the file.
 */
describe('HtmlPageRenderer at a sealed start', () => {
	let rootDir: string;
	let appConfig: EcoPagesAppConfig;
	const at = (relativePath: string) => path.join(rootDir, relativePath);

	beforeEach(async () => {
		rootDir = path.fromNative(mkdtempSync(path.join(tmpdir(), 'eco-html-sealed-')));
		vi.stubEnv('NODE_ENV', 'production');
		appConfig = finalizeServeConfig(
			{
				data: {
					rootFromGraph: '../..',
					integrations: [],
					stylesheets: describeStylesheetKinds(),
					sitemapPath: null,
					pageFormat: 'directory',
				},
				integrations: [],
			},
			{ serverGraph: { dir: at('dist/server'), cwd: rootDir } },
		);
	});

	afterEach(() => {
		vi.unstubAllEnvs();
		rmSync(rootDir, { recursive: true, force: true });
	});

	it('links the recorded classic script and module script, with no source deployed', async () => {
		const file = at('src/pages/index.html');
		const compiled = compileHtmlPage(
			file,
			'<main>Home</main><script src="./legacy.js"></script><script type="module" src="./counter.ts"></script>',
			{ srcDir: at('src') },
		);
		const keyed = {
			...compiled,
			assets: compiled.assets.map((asset) =>
				'filepath' in asset ? { ...asset, key: path.relative(rootDir, asset.filepath) } : asset,
			),
		};
		const output = path.join(appConfig.absolutePaths.distDir, 'assets/pages/legacy-1a2b.js');
		mkdirSync(path.dirname(output), { recursive: true });
		writeFileSync(output, 'var ready = true;');
		const ledger = requireAppRuntime(appConfig).processedAssets;
		ledger.record(
			AssetFactory.createFileScript({
				filepath: at('src/pages/legacy.js'),
				sourceKey: 'src/pages/legacy.js',
				classic: true,
			}),
			{ kind: 'script', filepath: output, inline: false },
		);
		ledger.seal();
		restorePrebuiltHtmlPageModuleScriptUrls(
			appConfig,
			new Map([['src/pages/counter.ts', '/assets/pages/counter-3c4d.js']]),
		);
		const renderer = new HtmlPageRenderer({
			appConfig,
			assetResolver: new LedgerAssetResolver(appConfig),
			resolvedIntegrationDependencies: [],
		});

		const html = String(
			await renderer.render({
				params: {},
				query: {},
				props: {},
				file,
				metadata: { title: 'Site', description: 'Site' },
				Page: reviveHtmlPageModule({ template: keyed }).default as IntegrationRendererRenderOptions['Page'],
				resolvedDependencies: [],
				HtmlTemplate: getBuiltInHtmlShell() as EcoComponent<HtmlTemplateProps>,
			}),
		);

		expect(html).toContain('<script src="/assets/pages/legacy-1a2b.js"></script>');
		expect(html).toContain('<script type="module" src="/assets/pages/counter-3c4d.js"></script>');
	});

	it('writes an authored inline script as the build checked it, with no parser', async () => {
		requireAppRuntime(appConfig).processedAssets.seal();
		const component = (() => '<div></div>') as EcoComponent;
		component.config = {
			identity: { id: 'shell', integration: 'html-pages', file: at('src/includes/html.tsx') },
			dependencies: { scripts: [{ content: "document.documentElement.dataset.theme = 'dark';" }] },
		};
		const resolver = new DependencyResolverService(appConfig, new LedgerAssetResolver(appConfig));

		const assets = await resolver.processComponentDependencies([component], 'html-pages');

		expect(assets).toEqual([
			expect.objectContaining({ inline: true, content: "document.documentElement.dataset.theme = 'dark';" }),
		]);
	});
});
