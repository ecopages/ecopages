import { path } from '@ecopages/file-system/path';
import type { EcoBuildPlugin } from '@ecopages/core/integration/build';
import type { DevTransformBundleContributor, DevTransformVendorEntries } from '@ecopages/core/integration/build';
import type { EcopagesJsxHmrStrategy } from '../ecopages-jsx-hmr-strategy.ts';

export type EcopagesJsxDevTransformContributorOptions = {
	strategy: EcopagesJsxHmrStrategy;
	getMdxLoaderPlugin: () => EcoBuildPlugin | undefined;
};

/** The JSX runtime subpaths a compiled Ecopages JSX module imports beyond its source. */
const JSX_RUNTIME_SPECIFIERS = ['@ecopages/jsx/jsx-runtime', '@ecopages/jsx/jsx-dev-runtime'] as const;

/**
 * Supplies Ecopages JSX module plugins for the core dev transform bundler.
 */
export class EcopagesJsxDevTransformContributor implements DevTransformBundleContributor {
	private readonly strategy: EcopagesJsxHmrStrategy;
	private readonly getMdxLoaderPlugin: () => EcoBuildPlugin | undefined;

	constructor(options: EcopagesJsxDevTransformContributorOptions) {
		this.strategy = options.strategy;
		this.getMdxLoaderPlugin = options.getMdxLoaderPlugin;
	}

	ownsModule(sourcePath: string): boolean {
		return this.strategy.ownsDevTransformEntrypoint(sourcePath);
	}

	async getModulePlugins(sourcePath: string): Promise<readonly EcoBuildPlugin[]> {
		if (!sourcePath.endsWith('.mdx')) {
			return [];
		}

		const mdxLoader = this.getMdxLoaderPlugin();
		return mdxLoader ? [mdxLoader] : [];
	}

	/**
	 * Declares the browser entries the integration's compiled modules import.
	 *
	 * @remarks
	 * The JSX transform of a `.tsx` or MDX module emits `jsx`/`jsxDEV` calls that import the runtime
	 * subpath of `@ecopages/jsx` even when the source never imports it, so the runtime must be in the
	 * vendor graph before the first response. It resolves from this package, which depends on it.
	 */
	getVendorEntries(): DevTransformVendorEntries {
		return {
			resolveFrom: path.dirname(path.fromFileUrl(import.meta.url)),
			specifiers: JSX_RUNTIME_SPECIFIERS,
		};
	}
}
