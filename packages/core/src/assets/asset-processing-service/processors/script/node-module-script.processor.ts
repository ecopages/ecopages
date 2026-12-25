import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { assertBrowserScriptAllowed } from '../../../../utils/denied-browser-files.ts';
import { requireBuildRuntime } from '../../../../utils/app-runtime.ts';
import type { EcoPagesAppConfig, IHmrManager } from '../../../../config/internal-types.ts';
import type { NodeModuleScriptAsset, ProcessedAsset } from '../../assets.types.ts';
import { BaseScriptProcessor } from '../base/base-script-processor.ts';

/**
 * Processes browser script assets whose entrypoint is referenced by package specifier.
 *
 * @remarks
 * Resolution stays app-boundary-first: prefer the active build adapter, then fall back
 * to ESM export-map resolution, and only then probe a small set of literal file paths.
 */
export class NodeModuleScriptProcessor extends BaseScriptProcessor<NodeModuleScriptAsset> {
	private readonly getHmrManager: () => IHmrManager | undefined;

	constructor(options: { appConfig: EcoPagesAppConfig; getHmrManager?: () => IHmrManager | undefined }) {
		super(options);
		this.getHmrManager = options.getHmrManager ?? (() => undefined);
	}

	/**
	 * Links a bundled package script to the URL an import of the package gets in development.
	 *
	 * @remarks
	 * A bundle of its own would carry a second copy of every module it shares with the modules that import the
	 * package, React for one, which breaks any state they hold. An absolute path is not a package, and an inline or
	 * unbundled script is copied as written, so neither is resolved this way.
	 */
	private async resolveDevelopmentUrl(dep: NodeModuleScriptAsset): Promise<ProcessedAsset | undefined> {
		const hmrManager = this.getHmrManager();
		if (!hmrManager?.isEnabled() || dep.inline || !this.shouldBundle(dep) || path.isAbsolute(dep.importPath)) {
			return undefined;
		}

		const rootDir = this.appConfig.rootDir;
		return {
			srcUrl: await hmrManager.resolveModuleUrl(dep.importPath, path.join(rootDir, 'package.json')),
			kind: dep.kind,
			position: dep.position,
			attributes: dep.attributes,
			excludeFromHtml: dep.excludeFromHtml,
			requiredElementAttribute: dep.requiredElementAttribute,
			requiredElementNamesUrl: dep.requiredElementNamesUrl,
			packageRole: dep.packageRole,
			groupedBundle: dep.groupedBundle,
			resolvedByDevServer: true,
		};
	}

	async process(dep: NodeModuleScriptAsset) {
		const developmentAsset = await this.resolveDevelopmentUrl(dep);
		if (developmentAsset) return developmentAsset;

		const modulePath = this.resolveModulePath(dep.importPath, this.appConfig.rootDir);
		assertBrowserScriptAllowed(this.appConfig.rootDir, modulePath);
		const moduleName = path.basename(modulePath);
		const filename = dep.name ?? `nm-${moduleName}`;
		const shouldBundle = this.shouldBundle(dep);
		if (dep.inline || !shouldBundle) {
			const content = fileSystem.readFileAsBuffer(modulePath).toString();
			const filepath = dep.inline ? undefined : path.join(this.getAssetsDir(), 'vendors', filename);

			if (filepath) {
				fileSystem.ensureDir(path.dirname(filepath));
				if (!fileSystem.exists(filepath) || fileSystem.readFileAsBuffer(filepath).toString() !== content) {
					fileSystem.copyFile(modulePath, filepath);
				}
			}

			return {
				filepath,
				sourceKey: this.sourceKeys.find(modulePath),
				content,
				kind: dep.kind,
				position: dep.position,
				attributes: dep.attributes,
				inline: dep.inline,
				excludeFromHtml: dep.excludeFromHtml,
				requiredElementAttribute: dep.requiredElementAttribute,
				requiredElementNamesUrl: dep.requiredElementNamesUrl,
				packageRole: dep.packageRole,
				bundledSourceKeys: this.getBundledSourceKeys(dep),
			};
		}

		const outdir = path.join(this.getAssetsDir(), 'vendors');
		const bundlerOptions = this.getBundlerOptions(dep);

		const bundledOutput = await this.bundleScript({
			entrypoint: modulePath,
			outdir,
			minify: this.isProduction,
			naming: bundlerOptions.naming ?? (dep.name ? `${dep.name}-[hash].[ext]` : '[name]-[hash].[ext]'),
			...bundlerOptions,
		});

		return {
			filepath: bundledOutput.filepath,
			sourceKey: this.sourceKeys.find(modulePath),
			kind: dep.kind,
			position: dep.position,
			attributes: dep.attributes,
			inline: dep.inline,
			excludeFromHtml: dep.excludeFromHtml,
			requiredElementAttribute: dep.requiredElementAttribute,
			requiredElementNamesUrl: dep.requiredElementNamesUrl,
			packageRole: dep.packageRole,
			bundledSourceKeys: this.getBundledSourceKeys(dep, bundledOutput.inputPaths),
		};
	}

	/**
	 * Resolves a node-module script entry from the current app boundary.
	 *
	 * @remarks
	 * The build adapter remains the primary resolution surface because Bun/native
	 * host-owned builds may have a more accurate view of aliases and package
	 * ownership than core does. The local fallback only runs when that adapter
	 * resolution is unavailable.
	 */
	private resolveModulePath(importPath: string, rootDir: string): string {
		if (path.isAbsolute(importPath) && fileSystem.exists(importPath)) {
			return importPath;
		}

		const buildAdapter = requireBuildRuntime(this.appConfig).buildAdapter;
		try {
			return buildAdapter.resolve(importPath, rootDir);
		} catch {
			return this.resolveModulePathFallback(importPath, rootDir);
		}
	}

	/**
	 * Resolves browser-owned script specifiers without relying on CommonJS resolution.
	 *
	 * @remarks
	 * This path intentionally stays ESM-first because these assets are emitted as
	 * browser scripts. We first ask Node's ESM resolver to evaluate the package
	 * export map from the app boundary. If that still fails, we fall back to a
	 * bounded filesystem probe so direct file installs and package subpaths like
	 * `pkg/client/entry` still resolve when the export map does not cover them.
	 */
	private resolveModulePathFallback(importPath: string, rootDir: string, maxDepth = 5): string {
		try {
			return path.fromFileUrl(
				import.meta.resolve(importPath, path.toFileUrl(path.join(rootDir, 'package.json')).href),
			);
		} catch {}

		let currentDir = rootDir;
		let remainingDepth = maxDepth;

		while (remainingDepth >= 0) {
			for (const candidatePath of this.getFallbackCandidatePaths(currentDir, importPath)) {
				if (fileSystem.exists(candidatePath)) {
					return candidatePath;
				}
			}

			const parentDir = path.dirname(currentDir);
			if (parentDir === currentDir) {
				break;
			}

			currentDir = parentDir;
			remainingDepth -= 1;
		}

		throw new Error(`Could not resolve module '${importPath}' from '${rootDir}'`);
	}

	/**
	 * Returns the file candidates we accept during the final literal filesystem probe.
	 *
	 * @remarks
	 * This is intentionally small and browser-entry-oriented: direct files, common
	 * JS extensions, and `index.*` entrypoints. If a package needs anything more
	 * exotic, it should resolve through the adapter or ESM export-map path above.
	 */
	private getFallbackCandidatePaths(rootDir: string, importPath: string): string[] {
		const moduleBasePath = path.join(rootDir, 'node_modules', importPath);

		return [
			moduleBasePath,
			`${moduleBasePath}.js`,
			`${moduleBasePath}.mjs`,
			`${moduleBasePath}.cjs`,
			path.join(moduleBasePath, 'index.js'),
			path.join(moduleBasePath, 'index.mjs'),
			path.join(moduleBasePath, 'index.cjs'),
		];
	}
}
