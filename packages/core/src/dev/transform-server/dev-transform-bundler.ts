import { contentHash } from '../../utils/content-hash.ts';
import { path } from '@ecopages/file-system/path';

import { BrowserBundleService } from '../../assets/browser-bundle.service.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { createDevTransformExternalizeImportsPlugin } from './dev-transform-externalize-plugin.ts';
import { rewriteModuleImports } from './dev-transform-import-rewriter.ts';
import { getDevelopmentStylesheetService } from '../stylesheets/development-stylesheet.service.ts';
import type { DevTransformVendorRegistry } from './dev-transform-vendor-registry.ts';
import type { DevTransformBundleContributor, DevTransformBundleResult } from './types.ts';
import type { EcoBuildPlugin } from '../../build/contracts/build-types.ts';
import { collectBuildEntryInputPaths, getBuildEntryOutput } from '../../build/build-graph.ts';
import { assertBuildSucceeded } from '../../build/build-log.ts';

/** One module compiled for the browser, before its imports are rewritten to URLs. */
export type CompiledDevModule = {
	code: string;
	/** The module and every file its plugins inlined or watched, which decide the output. */
	inputs: readonly string[];
	/**
	 * The names of the plugins that provided a module the compile inlined, such as the content Processor's resolver
	 * of a collection's generated module.
	 */
	plugins: readonly string[];
};

/** A plugin that does nothing but carry a compile's identity into the build request identity. */
function createCompileIdentityPlugin(identity: string): EcoBuildPlugin {
	return { name: 'ecopages-dev-transform-compile-identity', cacheKey: identity, setup: () => {} };
}

export type DevTransformBundlerOptions = {
	appConfig: EcoPagesAppConfig;
	contributors?: readonly DevTransformBundleContributor[];
	vendorRegistry: DevTransformVendorRegistry;
	extraModuleRoots?: readonly string[];
	/** The modules of installed packages the server serves, which a rewrite of one of them extends. */
	allowedFiles?: Set<string>;
	/** The real path every served file of `srcDir` or a workspace package lies in: the workspace root. */
	servingRoot?: string;
};

/**
 * Compiles one dev client module at a time to browser ESM, and rewrites its imports to URLs.
 */
export class DevTransformBundler {
	private readonly appConfig: EcoPagesAppConfig;
	private readonly browserBundleService: BrowserBundleService;
	private readonly vendorRegistry: DevTransformVendorRegistry;
	private readonly contributors: DevTransformBundleContributor[] = [];
	private readonly extraModuleRoots: readonly string[];
	private readonly allowedFiles: Set<string>;
	private readonly servingRoot: string | undefined;

	constructor(options: DevTransformBundlerOptions) {
		this.appConfig = options.appConfig;
		this.browserBundleService = new BrowserBundleService(options.appConfig);
		this.vendorRegistry = options.vendorRegistry;
		this.extraModuleRoots = options.extraModuleRoots ?? [];
		this.allowedFiles = options.allowedFiles ?? new Set();
		this.servingRoot = options.servingRoot;
		this.contributors.push(...(options.contributors ?? []));
	}

	addContributor(contributor: DevTransformBundleContributor): void {
		this.contributors.push(contributor);
	}

	/** The contributor whose plugins compile `sourcePath` in `variant`, or `undefined` for core's compile alone. */
	private selectContributor(sourcePath: string, variant?: string): DevTransformBundleContributor | undefined {
		return this.contributors.find((contributor) => contributor.ownsModule?.(sourcePath, variant));
	}

	/** Where a compile's output would land; nothing is written, but the output paths are named under it. */
	private resolveOutdir(): string {
		const distDir = this.appConfig.absolutePaths?.distDir ?? path.join(this.appConfig.rootDir, '.eco', 'assets');
		return path.join(distDir, '.dev-transform');
	}

	/**
	 * Rewrites the imports of browser ESM `code` whose source is `sourcePath`; see {@link rewriteModuleImports}.
	 *
	 * @remarks
	 * A stylesheet import is versioned by the output the development stylesheet service last produced for it, so an
	 * edit to one of its `@import` partials gives the importer a new URL.
	 */
	rewriteImports(code: string, sourcePath: string): Promise<{ code: string; dependencies: string[] }> {
		const stylesheets = getDevelopmentStylesheetService(this.appConfig);
		return rewriteModuleImports({
			code,
			sourcePath,
			srcDir: this.appConfig.absolutePaths.srcDir,
			projectRoot: this.appConfig.rootDir,
			extraModuleRoots: this.extraModuleRoots,
			allowedFiles: this.allowedFiles,
			servingRoot: this.servingRoot,
			resolveVendorImport: (specifier) => this.vendorRegistry.resolveVendorImport(specifier, sourcePath),
			moduleVersion: (resolvedPath) => stylesheets.version(resolvedPath),
		});
	}

	/**
	 * Compiles one module to browser ESM, with the plugins the app and its owning contributor apply, and leaves its
	 * imports as written.
	 *
	 * @remarks
	 * Every bare and project import stays external, so the output is this one module. The browser graph crawl
	 * reads the same compile the server rewrites and serves, so the two agree on its imports. The output stays in
	 * memory, so each compile returns the bytes its own build emitted, whatever another build of the module does.
	 *
	 * @param identity - The state the compile reads, such as the dev state generation and the source hash. It enters
	 * the build request identity, so a compile requested after a change never shares the build or the request-scoped
	 * result of a compile that read the state before it.
	 */
	async compileModule(sourcePath: string, variant?: string, identity?: string): Promise<CompiledDevModule> {
		const normalized = path.resolve(sourcePath);
		const contributor = this.selectContributor(normalized, variant);
		const pagePlugins = (await contributor?.getModulePlugins?.(normalized, variant)) ?? [];
		const entryKey = contentHash(variant ? `${normalized}?${variant}` : normalized, 16);
		const result = await this.browserBundleService.bundle({
			lane: 'hmr',
			entrypoints: { [entryKey]: normalized },
			outdir: this.resolveOutdir(),
			naming: '[name].js',
			writeToDisk: false,
			plugins: [
				createDevTransformExternalizeImportsPlugin(this.appConfig.rootDir),
				...pagePlugins,
				...(identity === undefined ? [] : [createCompileIdentityPlugin(identity)]),
			],
			minify: false,
			workerEntries: false,
			importAttributes: true,
		});

		assertBuildSucceeded(result, `[dev-transform] Transpile failed for ${normalized}`);

		const outputPath = getBuildEntryOutput(result, entryKey, this.appConfig.rootDir);
		const code = result.outputs.find((output) => output.path === outputPath)?.content;
		if (typeof code !== 'string') {
			throw new Error(`[dev-transform] No transpile output for ${normalized}`);
		}

		const inlinedInputs = collectBuildEntryInputPaths(result, normalized, this.appConfig.rootDir).filter(
			(filePath) => filePath !== normalized,
		);
		const plugins = new Set(Object.values(result.dependencyGraph.pluginModules ?? {}));
		return { code, inputs: [normalized, ...new Set(inlinedInputs)], plugins: [...plugins] };
	}

	/** Rewrites the imports of a {@link compileModule} result to URLs, which is what the server serves. */
	async rewriteCompiledModule(sourcePath: string, compiled: CompiledDevModule): Promise<DevTransformBundleResult> {
		const normalized = path.resolve(sourcePath);
		const rewritten = await this.rewriteImports(compiled.code, normalized);
		return {
			code: rewritten.code,
			dependencies: [...new Set([...rewritten.dependencies, ...compiled.inputs.slice(1)])],
		};
	}
}
