import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { path } from '@ecopages/file-system/path';
import type { EcoComponent, EcoFunctionComponent, EcoPageFile, HtmlTemplateProps, PageProps } from '@ecopages/core';
import { AssetProcessingService } from '@ecopages/core/integration/build';
import type { AppRuntime } from '@ecopages/core/integration';
import type { IntegrationRuntimeContext } from '@ecopages/core/integration';
import { finalizeEcoPagesConfig } from '@ecopages/core/config';
import { createEcopagesJsxRenderer } from '../ecopages-jsx-renderer.ts';
import type { JsxRenderable } from '@ecopages/jsx';
import { jsx } from '@ecopages/jsx/jsx-runtime';
import { test, vi } from 'vitest';
import { ejsxHmrOwnershipRecorder, getEjsxHmrOwnership } from '../ecopages-jsx-hmr-ownership.ts';
import { EcopagesJsxPlugin } from '../ecopages-jsx.plugin.ts';

const radiantEntryUrl = import.meta.resolve('@ecopages/radiant');
const radiantCustomElementEntryUrl = import.meta.resolve('@ecopages/radiant/decorators/custom-element');

const lightDomGlobalKeys = ['customElements', 'Element', 'HTMLElement', 'HTMLScriptElement', 'Node', 'window'] as const;

type LightDomGlobalKey = (typeof lightDomGlobalKeys)[number];

type FinalizedAppConfig = IntegrationRuntimeContext['appConfig'];

function createTestAssetProcessingService(appConfig: FinalizedAppConfig): AssetProcessingService {
	const service = new AssetProcessingService(appConfig);
	vi.spyOn(service, 'processDependencies').mockResolvedValue([]);
	return service;
}

class TestRadiantEcopagesJsxRenderer extends createEcopagesJsxRenderer({ radiantSsrEnabled: true }) {
	protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
		return (({ children }) =>
			jsx('html', { children: jsx('body', { children }) })) as EcoComponent<HtmlTemplateProps>;
	}
}

function createScopedModuleUrl(moduleUrl: string, token: string): string {
	const scopedUrl = new URL(moduleUrl);
	scopedUrl.searchParams.set('ecopages-jsx-test', token);
	return scopedUrl.href;
}

async function createAppConfig(rootDir: string): Promise<FinalizedAppConfig> {
	const appModuleLoader = {
		async importModule<T = unknown>(filePath: string): Promise<T> {
			return (await import(path.toFileUrl(filePath).href)) as T;
		},
		async importSourceModule<T = unknown>(sourceKey: string): Promise<T> {
			return (await import(path.toFileUrl(path.join(rootDir, sourceKey)).href)) as T;
		},
	} satisfies AppRuntime['moduleLoader'];

	const config = await finalizeEcoPagesConfig({
		rootDir,
		defaultMetadata: { title: '', description: '' },
		integrations: [new EcopagesJsxPlugin()],
	});
	config.appRuntime!.moduleLoader = appModuleLoader;
	return config;
}

async function withClearedLightDomGlobals<T>(run: () => Promise<T>): Promise<T> {
	const descriptors = new Map<LightDomGlobalKey, PropertyDescriptor | undefined>();

	for (const key of lightDomGlobalKeys) {
		descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
		Reflect.deleteProperty(globalThis, key);
	}

	try {
		return await run();
	} finally {
		for (const key of lightDomGlobalKeys) {
			Reflect.deleteProperty(globalThis, key);
			const descriptor = descriptors.get(key);

			if (descriptor) {
				Object.defineProperty(globalThis, key, descriptor);
			}
		}
	}
}

async function writeRadiantFixture(options: {
	componentPath: string;
	pagePath: string;
	scriptPath: string;
	token: string;
}): Promise<void> {
	const scopedRadiantEntryUrl = createScopedModuleUrl(radiantEntryUrl, `${options.token}-root`);
	const scopedRadiantCustomElementEntryUrl = createScopedModuleUrl(
		radiantCustomElementEntryUrl,
		`${options.token}-decorator`,
	);

	await writeFile(
		options.scriptPath,
		[
			`import { RadiantElement, signal } from ${JSON.stringify(scopedRadiantEntryUrl)};`,
			`import { customElement } from ${JSON.stringify(scopedRadiantCustomElementEntryUrl)};`,
			'',
			'class TopLevelRadiantCounterBase extends RadiantElement {',
			'\trender() {',
			'\t\treturn `<button data-testid="radiant-counter">${this.$.count}</button>`;',
			'\t}',
			'}',
			"signal({ hydrate: true, initial: 1 })(TopLevelRadiantCounterBase.prototype, 'count');",
			"const TopLevelRadiantCounter = customElement('top-level-radiant-counter')(TopLevelRadiantCounterBase);",
			'export { TopLevelRadiantCounter };',
		].join('\n'),
	);

	await writeFile(
		options.componentPath,
		[
			"import { TopLevelRadiantCounter } from './counter.script.mjs';",
			'',
			'export function renderCounterSetupState() {',
			"\treturn customElements.get('top-level-radiant-counter') === TopLevelRadiantCounter ? 'radiant-module-ready' : 'missing';",
			'}',
		].join('\n'),
	);

	await writeFile(
		options.pagePath,
		[
			"import { renderCounterSetupState } from './counter-component.mjs';",
			'',
			'export default function Page() {',
			'\treturn renderCounterSetupState();',
			'}',
			"Page.config = { identity: { id: 'page', file: 'page.mjs', integration: 'ecopages-jsx', defaultPage: true } };",
		].join('\n'),
	);
}

test('EcopagesJsxRenderer installs the Radiant light-dom environment before resolving JSX page modules', async () => {
	const tempDir = await mkdtemp(path.join(tmpdir(), 'ecopages-jsx-renderer-'));
	const pagePath = path.join(tempDir, 'page.mjs');
	const componentPath = path.join(tempDir, 'counter-component.mjs');
	const scriptPath = path.join(tempDir, 'counter.script.mjs');

	try {
		await writeRadiantFixture({
			componentPath,
			pagePath,
			scriptPath,
			token: 'resolve-page-module',
		});

		const appConfig = await createAppConfig(tempDir);
		const renderer = new TestRadiantEcopagesJsxRenderer({
			appConfig,
			assetResolver: createTestAssetProcessingService(appConfig),
			resolvedIntegrationDependencies: [],
		});

		await withClearedLightDomGlobals(async () => {
			assert.equal('HTMLElement' in globalThis, false);

			const result = await renderer.execute({ file: pagePath, params: {}, query: {} });
			const html = await new Response(result.body as BodyInit).text();

			assert.match(html, /radiant-module-ready/);
			assert.equal(typeof globalThis.HTMLElement, 'function');
			assert.equal(typeof globalThis.customElements?.get('top-level-radiant-counter'), 'function');
		});
	} finally {
		await rm(tempDir, { recursive: true, force: true });
	}
});

test('Radiant SSR host serialization loads through the documented public export', async () => {
	const radiantElementSsrRuntimeModuleUrl = import.meta.resolve('@ecopages/radiant/server/radiant-element-ssr');
	const radiantElementSsrRuntimeModule = await import(radiantElementSsrRuntimeModuleUrl);

	assert.equal(typeof radiantElementSsrRuntimeModule.resolveRadiantElementRenderBridge, 'function');
	assert.equal(typeof radiantElementSsrRuntimeModule.withServerRadiantElementSsrRuntime, 'function');
});

test('EcopagesJsxRenderer keeps MDX extension matching instance-owned', async () => {
	class DocsRenderer extends createEcopagesJsxRenderer({ mdxExtensions: ['.docs.mdx'] }) {
		public normalizeModule(file: string, module: EcoPageFile): EcoPageFile {
			return this.normalizeImportedPageFile(file, module);
		}
	}
	class GuideRenderer extends createEcopagesJsxRenderer({ mdxExtensions: ['.guide.mdx'] }) {
		public normalizeModule(file: string, module: EcoPageFile): EcoPageFile {
			return this.normalizeImportedPageFile(file, module);
		}
	}
	const appConfigA = await createAppConfig(tmpdir());
	const appConfigB = await createAppConfig(tmpdir());
	const rendererA = new DocsRenderer({
		appConfig: appConfigA,
		assetResolver: createTestAssetProcessingService(appConfigA),
		resolvedIntegrationDependencies: [],
	});
	const rendererB = new GuideRenderer({
		appConfig: appConfigB,
		assetResolver: createTestAssetProcessingService(appConfigB),
		resolvedIntegrationDependencies: [],
	});
	const page = (() => '') as EcoComponent;
	page.config = {
		identity: { id: 'page', file: '/tmp/page.docs.mdx', integration: 'ecopages-jsx' },
	};
	const module = { default: page } as EcoPageFile;

	assert.notEqual(rendererA.normalizeModule('/tmp/page.docs.mdx', module).default, page);
	assert.equal(rendererA.normalizeModule('/tmp/page.guide.mdx', module).default, page);
	assert.equal(rendererB.normalizeModule('/tmp/page.docs.mdx', module).default, page);
	assert.notEqual(rendererB.normalizeModule('/tmp/page.guide.mdx', module).default, page);
});

const mdxIdentity = { id: 'page', file: '/tmp/page.mdx', integration: 'ecopages-jsx' };

test.each([
	['middleware', 'as an export', { config: { identity: mdxIdentity }, middleware: [() => undefined] }],
	['middleware', 'on its config', { config: { identity: mdxIdentity, middleware: [() => undefined] } }],
	['stream', 'as an export', { config: { identity: mdxIdentity }, stream: true }],
	['cache, stream', 'on its config', { config: { identity: mdxIdentity, cache: 'dynamic', stream: true } }],
])('fails for an MDX Page that declares %s %s', async (option, _where, declared) => {
	const appConfig = await createAppConfig(tmpdir());
	const testRenderer = new (createEcopagesJsxRenderer({ mdxExtensions: ['.mdx'] }))({
		appConfig,
		assetResolver: createTestAssetProcessingService(appConfig),
		resolvedIntegrationDependencies: [],
	});
	vi.spyOn(testRenderer['pageModuleLoaderService'], 'importPageFile').mockResolvedValue({
		default: () => 'secret',
		...declared,
	} as unknown as EcoPageFile);

	await assert.rejects(testRenderer.loadPageModule('/tmp/page.mdx'), (error: Error) =>
		error.message.includes(`page.mdx declares ${option} outside eco.page()`),
	);
});

test('EcopagesJsxRenderer records declared content dependencies for HMR ownership', async () => {
	const rootDir = path.fromNative(tmpdir());
	const appConfig = await createAppConfig(rootDir);
	const OwnershipRecordingRenderer = createEcopagesJsxRenderer({ hmrOwnership: ejsxHmrOwnershipRecorder });
	const renderer = new OwnershipRecordingRenderer({
		appConfig,
		assetResolver: createTestAssetProcessingService(appConfig),
		resolvedIntegrationDependencies: [],
	});
	const demo = (() => '<demo></demo>') as EcoComponent;
	demo.config = {
		identity: { id: 'demo', file: path.join(rootDir, 'components/demo.tsx'), integration: 'ecopages-jsx' },
	};
	const content = (() => '<article>Content</article>') as EcoComponent;
	content.config = {
		identity: { id: 'intro', file: path.join(rootDir, 'content/docs/intro.mdx'), integration: 'ecopages-jsx' },
		dependencies: { components: [demo] },
	};
	const page = (() => '<main>Page</main>') as EcoFunctionComponent<PageProps, JsxRenderable>;
	page.config = {
		identity: {
			id: 'page',
			file: path.join(rootDir, 'pages/docs/[...slug]/index.tsx'),
			integration: 'ecopages-jsx',
		},
	};
	const htmlTemplate = (({ children }: { children?: unknown }) => children) as EcoFunctionComponent<
		HtmlTemplateProps,
		JsxRenderable
	>;
	htmlTemplate.config = {
		identity: { id: 'html', file: path.join(rootDir, 'html.tsx'), integration: 'ecopages-jsx' },
	};

	await renderer.render({
		file: path.join(rootDir, 'pages/docs/[...slug]/index.tsx'),
		Page: page,
		HtmlTemplate: htmlTemplate,
		metadata: { title: '', description: '' },
		resolvedDependencies: [],
		pageDependencyComponents: [content],
	});

	const { fileOwners } = getEjsxHmrOwnership();
	assert.equal(fileOwners.has(path.join(rootDir, 'content/docs/intro.mdx')), true);
	assert.equal(fileOwners.has(path.join(rootDir, 'components/demo.tsx')), true);
});
