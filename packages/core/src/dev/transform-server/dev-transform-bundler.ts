import { contentHash } from '../../utils/content-hash.ts';
import { path } from '@ecopages/file-system/path';

import { BrowserBundleService } from '../../assets/browser-bundle.service.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { resolveAppAssets } from '../../plugins/app-assets.ts';
import { createDevTransformExternalizeImportsPlugin } from './dev-transform-externalize-plugin.ts';
import type { AuthorizedFile, DevModuleAccess } from './dev-module-access.ts';
import { rewriteModuleImports, type BrowserImports, type ModuleVersion } from './dev-transform-import-rewriter.ts';
import type { ModuleVersionUse } from '../../types/dev-transform-types.ts';
import type { DevTransformVendorRegistry } from './dev-transform-vendor-registry.ts';
import type { DevTransformBundleContributor, DevTransformBundleResult } from './types.ts';
import type { EcoBuildPlugin } from '../../build/contracts/build-types.ts';
import { withModuleVariant } from '../../build/module-variant.ts';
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
	/** Which files may be compiled and imported. */
	access: DevModuleAccess;
};

/** A module that does not compile, with the files its plugins read before it failed. */
export class ModuleCompileError extends Error {
	readonly inputs: readonly string[];

	constructor(cause: unknown, inputs: readonly string[]) {
		super(cause instanceof Error ? cause.message : String(cause), { cause });
		this.name = 'ModuleCompileError';
		this.inputs = inputs;
	}
}

/**
 * Compiles one dev client module at a time to browser ESM, and rewrites its imports to URLs.
 */
export class DevTransformBundler {
	private readonly appConfig: EcoPagesAppConfig;
	private readonly browserBundleService: BrowserBundleService;
	private readonly vendorRegistry: DevTransformVendorRegistry;
	private readonly contributors: DevTransformBundleContributor[] = [];
	private readonly access: DevModuleAccess;

	constructor(options: DevTransformBundlerOptions) {
		this.appConfig = options.appConfig;
		this.browserBundleService = new BrowserBundleService(options.appConfig);
		this.vendorRegistry = options.vendorRegistry;
		this.access = options.access;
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
	 * `moduleVersion` names the version of each project module the code imports, which its URL carries. `imports` are
	 * those of `code` when the crawl read them, so both follow one resolution.
	 */
	rewriteImports(
		code: string,
		sourcePath: string,
		graphVersion: string,
		moduleVersion?: ModuleVersion,
		imports?: BrowserImports,
	): Promise<{ code: string; dependencies: string[]; moduleVersions: readonly ModuleVersionUse[] }> {
		return rewriteModuleImports({
			code,
			sourcePath,
			projectRoot: this.appConfig.rootDir,
			access: this.access,
			resolveVendorImport: (specifier) => this.vendorRegistry.resolveVendorImport(specifier, sourcePath),
			moduleVersion,
			graphVersion,
			imports,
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
	 * It takes an {@link AuthorizedFile}, so only a file the access policy allowed is compiled, and the build reads the
	 * real path that check judged, so a link retargeted since is neither read nor compiled.
	 *
	 * @param variant - The `eco-variant` the URL named. The module keeps it in its id, as in a production build, so a
	 * plugin tells the compiled forms of one file apart the same way in both.
	 * @param identity - The state the compile reads, such as the dev state generation and the source hash. It enters
	 * the build request identity, so a compile requested after a change never shares the build or the request-scoped
	 * result of a compile that read the state before it.
	 */
	async compileModule(file: AuthorizedFile, variant?: string, identity?: string): Promise<CompiledDevModule> {
		const { requestedPath: normalized, realPath: realFile } = file;
		const contributor = this.selectContributor(normalized, variant);
		const pagePlugins = (await contributor?.getModulePlugins?.(normalized, variant, this.access)) ?? [];
		const entryKey = contentHash(variant ? `${normalized}?${variant}` : normalized, 16);
		const result = await this.browserBundleService.bundle({
			lane: 'hmr',
			entrypoints: { [entryKey]: withModuleVariant(realFile, variant) },
			outdir: this.resolveOutdir(),
			naming: '[name].js',
			writeToDisk: false,
			plugins: [
				createDevTransformExternalizeImportsPlugin(
					this.appConfig.rootDir,
					resolveAppAssets(this.appConfig)?.extensions,
				),
				...pagePlugins,
				...(identity === undefined ? [] : [createCompileIdentityPlugin(identity)]),
			],
			minify: false,
			workerEntries: false,
			serverOnlyExportGuard: false,
			importAttributes: true,
			readSource: (file) => this.access.authorize(file)?.read(),
		});

		try {
			assertBuildSucceeded(result, `[dev-transform] Transpile failed for ${normalized}`);
		} catch (error) {
			if (result.success) throw error;
			throw new ModuleCompileError(error, result.watchFiles ?? []);
		}

		const outputPath = getBuildEntryOutput(result, entryKey, this.appConfig.rootDir);
		const code = result.outputs.find((output) => output.path === outputPath)?.content;
		if (typeof code !== 'string') {
			throw new Error(`[dev-transform] No transpile output for ${normalized}`);
		}

		const inlinedInputs = collectBuildEntryInputPaths(result, realFile, this.appConfig.rootDir).filter(
			(filePath) => filePath !== normalized && filePath !== realFile,
		);
		const plugins = new Set(Object.values(result.dependencyGraph.pluginModules ?? {}));
		return { code, inputs: [normalized, ...new Set(inlinedInputs)], plugins: [...plugins] };
	}

	/** Rewrites the imports of a {@link compileModule} result to URLs, which is what the server serves. */
	async rewriteCompiledModule(
		sourcePath: string,
		compiled: CompiledDevModule,
		graphVersion: string,
		moduleVersion?: ModuleVersion,
		imports?: BrowserImports,
	): Promise<DevTransformBundleResult> {
		const normalized = path.resolve(sourcePath);
		const rewritten = await this.rewriteImports(compiled.code, normalized, graphVersion, moduleVersion, imports);
		return {
			code: rewritten.code,
			dependencies: [...new Set([...rewritten.dependencies, ...compiled.inputs.slice(1)])],
			moduleVersions: rewritten.moduleVersions,
		};
	}
}
