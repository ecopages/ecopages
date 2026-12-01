import { contentHash } from '../../utils/content-hash.ts';
import { path } from '@ecopages/file-system/path';

import { fileSystem } from '@ecopages/file-system';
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
	/** The contributor whose plugins compiled it, or `undefined` for core's compile alone. */
	contributor: DevTransformBundleContributor | undefined;
	/** The module and every file its plugins inlined, which decide the output. */
	inputs: readonly string[];
	/** The source version the compile was requested for, when the caller gave one. */
	version?: string;
};

/** A plugin that does nothing but carry the source version into the build request identity. */
function createSourceVersionPlugin(version: string): EcoBuildPlugin {
	return { name: 'ecopages-dev-transform-source-version', cacheKey: version, setup: () => {} };
}

export type DevTransformBundlerOptions = {
	appConfig: EcoPagesAppConfig;
	contributors?: readonly DevTransformBundleContributor[];
	vendorRegistry: DevTransformVendorRegistry;
	extraModuleRoots?: readonly string[];
};

/**
 * Transpiles one dev client module at a time to browser ESM with rewritten imports.
 */
export class DevTransformBundler {
	private readonly appConfig: EcoPagesAppConfig;
	private readonly browserBundleService: BrowserBundleService;
	private readonly vendorRegistry: DevTransformVendorRegistry;
	private readonly contributors: DevTransformBundleContributor[] = [];
	private readonly extraModuleRoots: readonly string[];

	constructor(options: DevTransformBundlerOptions) {
		this.appConfig = options.appConfig;
		this.browserBundleService = new BrowserBundleService(options.appConfig);
		this.vendorRegistry = options.vendorRegistry;
		this.extraModuleRoots = options.extraModuleRoots ?? [];
		this.contributors.push(...(options.contributors ?? []));
	}

	addContributor(contributor: DevTransformBundleContributor): void {
		this.contributors.push(contributor);
	}

	/** The contributor whose plugins compile `sourcePath` in `variant`, or `undefined` for core's compile alone. */
	selectContributor(sourcePath: string, variant?: string): DevTransformBundleContributor | undefined {
		return this.contributors.find((contributor) => contributor.ownsModule?.(sourcePath, variant));
	}

	private resolveTempOutdir(): string {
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
	 * reads the same compile the server rewrites and serves, so the two agree on its imports.
	 */
	/**
	 * @param version - The state of the source the compile must read, such as its generation and hash. It enters the
	 * build request identity, so a compile requested after a save never shares the build or the request-scoped result
	 * of a compile that read the source before it.
	 */
	async compileModule(sourcePath: string, variant?: string, version?: string): Promise<CompiledDevModule> {
		const normalized = path.resolve(sourcePath);
		const contributor = this.selectContributor(normalized, variant);
		const pagePlugins = (await contributor?.getModulePlugins?.(normalized, variant)) ?? [];
		const tempDir = this.resolveTempOutdir();
		fileSystem.ensureDir(tempDir);

		/**
		 * @remarks
		 * Entry key is a path hash so concurrent transpiles of different modules that
		 * share a basename (e.g. multiple `index.tsx`) never collide on disk output.
		 */
		const entryKey = contentHash(variant ? `${normalized}?${variant}` : normalized, 16);
		const result = await this.browserBundleService.bundle({
			lane: 'hmr',
			entrypoints: { [entryKey]: normalized },
			outdir: tempDir,
			naming: '[name].js',
			plugins: [
				createDevTransformExternalizeImportsPlugin(this.appConfig.rootDir),
				...pagePlugins,
				...(version === undefined ? [] : [createSourceVersionPlugin(version)]),
			],
			minify: false,
			workerEntries: false,
			importAttributes: true,
		});

		assertBuildSucceeded(result, `[dev-transform] Transpile failed for ${normalized}`);

		const outputPath = getBuildEntryOutput(result, entryKey, this.appConfig.rootDir);
		if (!outputPath) {
			throw new Error(`[dev-transform] No transpile output for ${normalized}`);
		}

		const inlinedInputs = collectBuildEntryInputPaths(result, normalized, this.appConfig.rootDir).filter(
			(filePath) => filePath !== normalized,
		);
		return {
			code: fileSystem.readFileSync(outputPath),
			contributor,
			inputs: [normalized, ...new Set(inlinedInputs)],
			version,
		};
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

	async transpileModule(sourcePath: string, variant?: string, version?: string): Promise<DevTransformBundleResult> {
		return this.rewriteCompiledModule(sourcePath, await this.compileModule(sourcePath, variant, version));
	}
}
