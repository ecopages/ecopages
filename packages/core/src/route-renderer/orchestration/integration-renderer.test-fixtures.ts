import { vi } from 'vitest';
import { createAppRuntime } from '../../config/assembly/app-runtime.ts';
import { IntegrationRenderer, type HtmlDocumentContribution } from './integration-renderer.ts';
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
		getDevToolbarContribution: () => undefined,
		getDefaultContext: vi.fn(),
		handleFileChanges: vi.fn(),
		reportBuildError: vi.fn(),
		appliesInPlaceOnForeignPages: () => false,
	};
}
