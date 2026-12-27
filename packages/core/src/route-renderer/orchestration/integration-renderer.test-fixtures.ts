import { vi } from 'vitest';
import { createAppRuntime } from '../../config/assembly/app-runtime.ts';
import {
	createIntegrationRenderer,
	IntegrationRenderer,
	type HtmlDocumentContribution,
	type IntegrationRendererHooks,
} from './integration-renderer.ts';
import type { RenderDelivery } from '../../types/streamed-render.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import type { AppModuleLoaderContract } from '../../build/server/app-module-loader.service.ts';
import { getComponentRenderContext, type ForeignChildRuntime } from '../../eco/component-render-context.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import type { AssetResolver, ProcessedAsset } from '../../assets/asset-processing-service/index.ts';
import type {
	ComponentRenderInput,
	ComponentRenderResult,
	EcoPagesElement,
	IntegrationRendererRenderOptions,
	EcoPageFile,
	RouteRendererBody,
	EcoComponent,
	HtmlTemplateProps,
	IHmrManager,
} from '../../types/contracts.ts';
import { attachBuildRuntime } from '../../config/assembly/build-runtime.ts';

/**
 * Gives a hand-built Page the identity the build attributes to the route file that declares it.
 *
 * @remarks
 * A route module must default-export a Page whose identity names its own file, which the identity transform
 * stamps in a real app. A Page that already has an identity keeps it.
 */
export function declaredPage<TModule extends EcoPageFile>(module: TModule, file: string, integration: string): TModule {
	const page = module.default as EcoComponent | undefined;
	if (typeof page !== 'function' || page.config?.identity) return module;
	page.config = { ...page.config, identity: { id: file, file, integration, defaultPage: true } };
	return module;
}

export function createMockIntegrationPlugin(
	plugin: { name: string } & Record<string, unknown>,
): EcoPagesAppConfig['integrations'][number] {
	return {
		getRenderer: vi.fn(),
		setup: vi.fn(async () => {}),
		refreshResolvedIntegrationDependencies: vi.fn(async () => {}),
		hmr: vi.fn(),
		...plugin,
		plugins:
			typeof plugin.plugins === 'function'
				? plugin.plugins
				: () => (Array.isArray(plugin.plugins) ? plugin.plugins : []),
	} as unknown as EcoPagesAppConfig['integrations'][number];
}

export function createMockAppConfig(overrides: Partial<EcoPagesAppConfig> = {}): EcoPagesAppConfig {
	const config = {
		rootDir: '/app',
		distDir: 'dist',
		absolutePaths: {
			pagesDir: '/app/pages',
			htmlTemplatePath: '/app/index.ts',
		},
		loaders: new Map(),
		processors: new Map(),
		integrations: [],
		defaultMetadata: {
			title: 'Default Title',
			description: 'Default Description',
		},
		srcDir: '/app',
		...overrides,
	} as unknown as EcoPagesAppConfig;
	createAppRuntime(config);
	attachBuildRuntime(config);
	return config;
}

export const testAppConfig = createMockAppConfig();

export const testAssetService = {
	processDependencies: vi.fn(() => Promise.resolve([])),
	processDependenciesInDeclarationOrder: vi.fn(() => Promise.resolve([])),
} as unknown as AssetResolver;

/**
 * Concrete implementation with ed file loading for testing purposes.
 */
export class TestIntegrationRenderer extends IntegrationRenderer<EcoPagesElement> {
	name = 'test-renderer';
	ForeignChildRuntimeCreationCount = 0;

	PageModule: EcoPageFile | null = null;
	HtmlTemplate: EcoComponent<HtmlTemplateProps> | null = null;
	UseDocumentShellRender = false;
	RenderedBody: RouteRendererBody = '<html><body>Test Page</body></html>';
	RenderBodyFactory:
		| ((context: ReturnType<typeof getComponentRenderContext>) => RouteRendererBody | Promise<RouteRendererBody>)
		| null = null;
	MockComponentRenderResult: ComponentRenderResult | null = null;
	ImportedFiles: string[] = [];
	HtmlContributions: HtmlDocumentContribution[] = [];

	override async render(options: IntegrationRendererRenderOptions<EcoPagesElement>): Promise<RouteRendererBody> {
		if (this.UseDocumentShellRender) {
			return super.render(options);
		}

		if (this.RenderBodyFactory) {
			return await this.RenderBodyFactory(getComponentRenderContext());
		}

		return this.RenderedBody;
	}

	override async renderComponent(_input: ComponentRenderInput): Promise<ComponentRenderResult> {
		if (this.MockComponentRenderResult) {
			return this.MockComponentRenderResult;
		}

		return super.renderComponent(_input);
	}

	protected override async importPageFile(_file: string): Promise<EcoPageFile> {
		this.ImportedFiles.push(_file);
		if (!this.PageModule) throw new Error('Mock page module not set');
		return declaredPage(this.PageModule, _file, this.name);
	}

	protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
		if (!this.HtmlTemplate) throw new Error('Mock HTML template not set');
		return this.HtmlTemplate;
	}

	protected override async resolveDependencies(
		_components: (EcoComponent | Partial<EcoComponent>)[],
	): Promise<ProcessedAsset[]> {
		return [];
	}

	protected override createForeignChildRuntime(options: {
		renderInput: ComponentRenderInput;
		rendererCache: Map<string, IntegrationRenderer<any>>;
	}): ForeignChildRuntime {
		this.ForeignChildRuntimeCreationCount += 1;

		return super.createForeignChildRuntime(options);
	}

	protected override getHtmlDocumentContributions(_options?: {
		partial?: boolean;
	}): HtmlDocumentContribution[] | undefined {
		return this.HtmlContributions;
	}
}

/** An HMR manager that reports itself enabled and does nothing else, for renders that record what HMR reads. */
export function createEnabledHmrManager(): IHmrManager {
	return {
		registerStrategy: vi.fn(),
		registerDevTransformContributor: vi.fn(),
		registerEntrypoint: vi.fn(),
		registerScriptEntrypoint: vi.fn(),
		invalidateCompiledModules: vi.fn(),
		markFilesChanged: vi.fn(),
		settleBuildErrors: vi.fn(async () => {}),
		markPluginModulesStale: vi.fn(),
		registerEntrypoints: vi.fn(),
		resolveModuleUrl: vi.fn(),
		setEnabled: vi.fn(),
		stop: vi.fn(),
		isEnabled: () => true,
		broadcast: vi.fn(),
		getWatchedFiles: () => new Map(),
		getRegisteredEntrypoints: () => new Map(),
		tryHandleDevClientRequest: async () => null,
		injectDevClientRuntimes: async (response: Response) => response,
		serveDevDocument: async (_request: Request, response: Response) => response,
		getLatestChange: () => 0,
		getDevToolbarContribution: () => undefined,
		getDefaultContext: vi.fn(),
		handleFileChanges: vi.fn(),
		reportBuildError: vi.fn(),
		updatesPage: () => true,
		appliesInPlaceOnForeignPages: () => false,
	};
}

/**
 * A boundary of the test Integration: returns the placeholder to put in the markup.
 *
 * @remarks
 * `load` receives the render's signal and a `boundary` for content nested in this one.
 */
export type TestBoundary = (
	load: (signal: AbortSignal, boundary: TestBoundary) => string | Promise<string>,
	options?: { fallback?: string; retriesInBrowser?: boolean },
) => string;

/** What the test Integration passes a component beside its props. */
export type TestBoundaryProps = {
	boundary: TestBoundary;
	/** The render's abort signal. */
	signal: AbortSignal | undefined;
	/** The render's CSP nonce. */
	nonce: string | undefined;
	/** Adds a frame that only carries a script. */
	script: (code: string) => void;
};

type PendingBoundary = {
	id: string;
	load: Parameters<TestBoundary>[0];
	fallback: string;
	retriesInBrowser: boolean;
};

async function renderTestComponent(input: ComponentRenderInput, delivery: RenderDelivery | undefined) {
	const boundaries: PendingBoundary[] = [];
	const scripts: string[] = [];
	const boundary: TestBoundary = (load, options = {}) => {
		const id = `b-${delivery?.renderId}-${boundaries.length}`;
		const fallback = options.fallback ?? 'Loading';
		boundaries.push({ id, load, fallback, retriesInBrowser: options.retriesInBrowser ?? false });
		return `<!--${id}-->${fallback}<!--/${id}-->`;
	};
	const component = input.component as unknown as (props: Record<string, unknown>) => string | Promise<string>;
	const html = await component({
		...input.props,
		children: input.children,
		boundary,
		signal: delivery?.signal,
		nonce: delivery?.nonce,
		script: (code: string) => scripts.push(code),
	});

	const settle = async ({ id, load, fallback, retriesInBrowser }: PendingBoundary) => {
		const { signal, onError } = delivery!;
		const aborted = new Promise<never>((_resolve, reject) => {
			if (signal.aborted) reject(signal.reason);
			signal.addEventListener('abort', () => reject(signal.reason));
		});
		try {
			return { id, fallback, content: await Promise.race([load(signal, boundary), aborted]) };
		} catch (error) {
			onError(error, { retriesInBrowser });
			return { id, fallback, content: undefined };
		}
	};

	return { html, boundaries, scripts, settle };
}

const testComponentResult = { canAttachAttributes: true, integrationName: 'streaming' };

const testStreamingHooks: IntegrationRendererHooks = {
	renderComponent: async (input) => {
		const { boundaries, settle, ...render } = await renderTestComponent(input, input.delivery);
		let html = render.html;
		for (let index = 0; index < boundaries.length; index += 1) {
			const { id, fallback, content } = await settle(boundaries[index]);
			if (content !== undefined) html = html.replace(`<!--${id}-->${fallback}<!--/${id}-->`, () => content);
		}
		return { ...testComponentResult, html };
	},
	streamComponent: async (input, delivery) => {
		const { html, boundaries, scripts, settle } = await renderTestComponent(input, delivery);
		const nonce = delivery.nonce ? ` nonce="${delivery.nonce}"` : '';
		async function* frames() {
			for (const code of scripts) yield { before: `<script${nonce}>${code}</script>`, html: '', after: '' };
			const pending = new Map<string, ReturnType<typeof settle>>();
			let started = 0;
			while (true) {
				for (; started < boundaries.length; started += 1) {
					pending.set(boundaries[started].id, settle(boundaries[started]));
				}
				if (pending.size === 0) return;
				const { id, content } = await Promise.race(pending.values());
				pending.delete(id);
				if (content === undefined) continue;
				yield {
					before: `<template data-for="${id}">`,
					html: content,
					after: `</template><script${nonce}>$reveal("${id}")</script>`,
				};
			}
		}
		return { ...testComponentResult, shell: html, frames: frames() };
	},
};

const testHtmlTemplate = (({ children }: HtmlTemplateProps) =>
	`<html><head><title>Test</title></head><body>${String(children ?? '')}</body></html>`) as EcoComponent<HtmlTemplateProps>;

/**
 * An app with the test Integrations: `streaming` renders boundaries, `other` owns Foreign Children and
 * `finished-only` has no streaming hook.
 */
export function createStreamingApp(
	overrides: {
		globalAssets?: ProcessedAsset[];
		htmlTemplate?: EcoComponent<HtmlTemplateProps>;
		documentContributions?: IntegrationRendererHooks['documentContributions'];
		composePage?: IntegrationRendererHooks['composePage'];
	} = {},
) {
	const renderers = new Map<string, IntegrationRenderer<EcoPagesElement>>();
	const integrations = ['streaming', 'other', 'finished-only'].map((name) =>
		createMockIntegrationPlugin({
			name,
			extensions: [],
			getRenderer: () => renderers.get(name),
			getResolvedIntegrationDependencies: () => (name === 'streaming' ? (overrides.globalAssets ?? []) : []),
			...(name === 'streaming' ? { ssrScriptPreload: 'own' } : {}),
		}),
	);
	const appConfig = createMockAppConfig({ integrations });
	const importModule = async () => ({});
	requireAppRuntime(appConfig).moduleLoader = {
		importModule,
		importSourceModule: importModule,
	} as unknown as AppModuleLoaderContract;

	const hooks: Record<string, Parameters<typeof createIntegrationRenderer>[1]> = {
		streaming: ({ createSsrScriptPreloader }) => {
			createSsrScriptPreloader({ cacheScope: 'streaming', integrationName: 'streaming' });
			return {
				...testStreamingHooks,
				documentContributions: overrides.documentContributions,
				composePage: overrides.composePage,
				renderCustomElements: (html) =>
					html.replaceAll('<x-el></x-el>', '<x-el><template shadowrootmode="open">ssr</template></x-el>'),
			};
		},
		other: {
			renderComponent: async (input) => ({
				html: `<other-owner>${await (input.component as unknown as (props: unknown) => string)(input.props)}</other-owner>`,
				canAttachAttributes: false,
				integrationName: 'other',
			}),
		},
		'finished-only': { renderComponent: testStreamingHooks.renderComponent },
	};
	for (const name of Object.keys(hooks)) {
		class TestAppRenderer extends createIntegrationRenderer(name, hooks[name]) {
			protected override async getHtmlTemplate() {
				return overrides.htmlTemplate ?? testHtmlTemplate;
			}
		}
		renderers.set(name, new TestAppRenderer({ appConfig, assetResolver: testAssetService }));
	}

	return { appConfig, renderer: (name = 'streaming') => renderers.get(name)! };
}
