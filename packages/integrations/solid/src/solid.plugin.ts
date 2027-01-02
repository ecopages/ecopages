import type { ClientRouterOptions } from '@ecopages/core/client';
import { getStylesheetKinds, requireAppRuntime, type IntegrationRuntimeContext } from '@ecopages/core/integration';
import { createForeignBoundaryPlugin, createForeignModuleReader } from '@ecopages/core/integration/browser-graph';
import { IntegrationPlugin, type AppTypes, type EcoBuildPlugin } from '@ecopages/core/integration/build';
import { findIntegrationForFile } from '@ecopages/core/serve';
import { appendMdxExtensions, mdxFileTypes } from '@ecopages/mdx/core/utils';
import type { CompileOptions } from '@mdx-js/mdx';
import {
	createLazyImportPlugin,
	createLazyModuleIdPlugin,
	createServerOnlyCodePlugin,
	createSolidCompilerPlugin,
} from './build/compiler-plugins.ts';
import {
	createSolidMdxLoaderPlugin,
	resolveSolidMdxCompilerOptions,
	type SolidMdxOptions,
} from './build/mdx-loader-plugin.ts';
import { createSolidDevTransformContributor } from './dev/dev-transform-contributor.ts';
import { SolidHmrStrategy } from './dev/solid-hmr-strategy.ts';
import { isRootOfDocument } from './root/root-assets.ts';
import { createSolidOwnership } from './solid-ownership.ts';
import { createServeIntegration, type SolidServeOptions } from './serve.ts';
import { FOREIGN_BOUNDARY_PACKAGE, SOLID_PLUGIN_NAME } from './solid.constants.ts';

export type { SolidMdxOptions } from './build/mdx-loader-plugin.ts';
export type { SolidServeOptions } from './serve.ts';

/** Options of the Solid Integration. */
export type SolidOptions = Omit<SolidServeOptions, 'mdxExtensions' | 'router'> & {
	/**
	 * The client router of the Pages, which follows links without loading a document and keeps the Layouts consecutive
	 * Pages share. Pass its options, or `false` to have each link load a document. It needs Pages that hydrate.
	 *
	 * @default true, and `false` with `hydratePages: false`
	 */
	router?: boolean | ClientRouterOptions;
	/**
	 * Enables MDX compilation for Solid. When provided, Solid compiles matching `.mdx` files through `@ecopages/mdx`
	 * with preserved JSX and `@solidjs/compiler`.
	 */
	mdx?: SolidMdxOptions;
};

/** What an MDX file compiled for Solid exports: the body of its `declare module`. */
const SOLID_MDX_FILE_TYPE = `import type { EcoComponent, EcoComponentConfig, GetMetadata } from '@ecopages/core';
import type { JSX } from '@solidjs/web';

const MDXComponent: EcoComponent<Record<string, unknown>, JSX.Element>;
export const config: EcoComponentConfig | undefined;
export const getMetadata: GetMetadata | undefined;
export default MDXComponent;`;

/** @throws When a client router is asked for Pages that do not hydrate. */
function resolveHydration<T extends Pick<SolidOptions, 'hydratePages' | 'router'>>({
	router: routerOption,
	...options
}: T): Omit<T, 'router'> & Pick<SolidServeOptions, 'router'> {
	const { hydratePages = true } = options;
	if (routerOption && !hydratePages) {
		throw new TypeError(
			'solidPlugin: `hydratePages: false` cannot be combined with `router`, which runs Pages that hydrate. Remove one of the two.',
		);
	}
	const router = (routerOption ?? hydratePages) === true ? {} : routerOption || undefined;
	return { ...options, ...(router && { router }) };
}

function resolveSolidOptions(options: SolidOptions = {}): {
	serve: SolidServeOptions;
	mdxExtensions: string[];
	mdxCompilerOptions?: CompileOptions;
} {
	const { mdx, extensions: userExtensions, ...hydration } = options;
	const rest = resolveHydration(hydration);
	if (mdx === undefined) {
		return {
			serve: { ...rest, ...(userExtensions !== undefined && { extensions: userExtensions }) },
			mdxExtensions: [],
		};
	}

	const extensions = [...(userExtensions ?? ['.tsx'])];
	const mdxExtensions = [...(mdx.extensions ?? ['.mdx'])];
	appendMdxExtensions(extensions, mdxExtensions);

	return {
		serve: { ...rest, extensions, mdxExtensions },
		mdxExtensions,
		mdxCompilerOptions: resolveSolidMdxCompilerOptions(mdx),
	};
}

/** The build half of the Solid Integration. */
export class SolidPlugin extends IntegrationPlugin {
	private readonly mdxExtensions: string[];
	private readonly mdxCompilerOptions?: CompileOptions;

	constructor(options: SolidOptions = {}) {
		const { serve, mdxExtensions, mdxCompilerOptions } = resolveSolidOptions(options);
		super({
			serve: { module: '@ecopages/solid/serve', options: serve },
			serveIntegration: createServeIntegration(serve),
		});
		this.mdxExtensions = mdxExtensions;
		this.mdxCompilerOptions = mdxCompilerOptions;
	}

	override contentExtensions(): readonly string[] {
		return this.mdxCompilerOptions ? this.mdxExtensions : [];
	}

	/** Types the imports of MDX files as Solid Components when MDX is enabled. */
	override appTypes(): AppTypes {
		return this.mdxCompilerOptions ? { fileTypes: mdxFileTypes(this.mdxExtensions, SOLID_MDX_FILE_TYPE) } : {};
	}

	override plugins(app: IntegrationRuntimeContext['appConfig']): EcoBuildPlugin[] {
		const ownerOf = (file: string) => findIntegrationForFile(app.integrations, file)?.name;
		const owns = createSolidOwnership(app.integrations);
		const mdxLoader = this.mdxCompilerOptions
			? createSolidMdxLoaderPlugin({
					compilerOptions: this.mdxCompilerOptions,
					extensions: this.mdxExtensions,
					projectRoot: app.rootDir,
					requestPipelineMetrics: requireAppRuntime(app).requestPipelineMetrics,
					stylesheets: getStylesheetKinds(app),
					basePath: app.basePath,
				})
			: undefined;
		return [
			...(mdxLoader ? [mdxLoader] : []),
			createServerOnlyCodePlugin({ owns, mdxExtensions: this.mdxExtensions }),
			createForeignBoundaryPlugin({
				boundary: { integration: SOLID_PLUGIN_NAME, module: FOREIGN_BOUNDARY_PACKAGE },
				projectRoot: app.rootDir,
				isForeignFile: (file) => ![undefined, SOLID_PLUGIN_NAME].includes(ownerOf(file)),
				foreignModuleOf: createForeignModuleReader({ rootDir: app.rootDir, integrationOf: ownerOf }),
				graphOf: () => ({ owns, shares: (file) => !owns(file) }),
			}),
			createLazyImportPlugin(this.mdxExtensions),
			createLazyModuleIdPlugin(app, this.mdxExtensions),
			createSolidCompilerPlugin('server', { owns, mdxExtensions: this.mdxExtensions }),
			createSolidCompilerPlugin('browser', { owns, mdxExtensions: this.mdxExtensions }),
		];
	}

	override hmr(context: IntegrationRuntimeContext): void {
		super.hmr(context);
		const manager = context.runtime.build?.hmr;
		if (!manager) return;
		const owns = createSolidOwnership(context.appConfig.integrations);
		const strategy = new SolidHmrStrategy(manager.getDefaultContext(), {
			owns,
			isHydrated: (file) => isRootOfDocument(context.appConfig, file),
		});
		manager.registerStrategy(strategy);
		const browserPlugins = this.plugins(context.appConfig).filter(
			({ environments }) => !environments || environments.includes('browser'),
		);
		manager.registerDevTransformContributor(createSolidDevTransformContributor({ owns, strategy, browserPlugins }));
	}
}

/** Registers Solid in `eco.config.ts`. */
export const solidPlugin = (options?: SolidOptions): SolidPlugin => new SolidPlugin(options);
