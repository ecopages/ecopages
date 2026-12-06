import type { MdxCompilerOptionsInput } from '@ecopages/mdx/core/utils';
import type { EcoComponent } from '@ecopages/core';
import type { AssetDefinition, SourceKeys } from '@ecopages/core/integration';

/**
 * MDX configuration for the JSX integration.
 *
 * Mirrors Ecopages' built-in combined integration pattern where a single
 * JSX-capable plugin can own both `.tsx` and `.mdx` route files.
 */
export type EcopagesJsxMdxOptions = MdxCompilerOptionsInput;

/** Options for the JSX integration plugin. */
export type EcopagesJsxPluginOptions = {
	/** Optional JSX route extensions. Defaults to `.tsx`. */
	extensions?: string[];
	integrationDependencies?: AssetDefinition[];
	/**
	 * Whether to enable the Radiant SSR contract for JSX apps.
	 *
	 * When enabled, Ecopages JSX installs the Radiant server SSR runtime so
	 * intrinsic custom elements can render specialized host markup during SSR.
	 *
	 * Set to `false` when pages do not use Radiant web components.
	 * @default true
	 */
	radiant?: boolean;
	/** Optional MDX integration configuration. */
	mdx?: EcopagesJsxMdxOptions;
};

export type EcopagesJsxRendererConfig = {
	mdxExtensions?: string[];
	radiantSsrEnabled?: boolean;
	/** Records the files each render read, for HMR. The build half passes it; a production start records nothing. */
	hmrOwnership?: EjsxHmrOwnershipRecorder;
};

/** Records which source files a render tree read, for the Ecopages JSX HMR strategy. */
export type EjsxHmrOwnershipRecorder = {
	withScope<T>(render: () => T | Promise<T>): Promise<T>;
	record(components: ReadonlyArray<EcoComponent | undefined>, keys: SourceKeys): void;
};

export type { AssetDefinition };
