import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { assertBrowserScriptAllowed } from '../../../../utils/denied-browser-files.ts';
import type { EcoPagesAppConfig, IHmrManager } from '../../../../config/internal-types.ts';
import type { ProcessedAsset, ResolvedFileScriptAsset } from '../../assets.types.ts';
import { assertBrowserOutputInsideDist, sourceRelativeBrowserAssetPath } from '../../../browser-asset-output.ts';
import { writeHashedBrowserAsset } from '../../../hashed-browser-asset.ts';
import { BaseScriptProcessor } from '../base/base-script-processor.ts';
import { classicScriptOutputName, compileClassicScript } from './classic-script-compiler.ts';
import { findWorkerEntrySource } from '../../../../build/worker-urls.ts';

/**
 * @throws When an inline script, or a module it imports, starts a worker the build emits: inline, the script's
 * `import.meta.url` is the page URL, so the worker URL would resolve against the page instead of the worker file.
 */
export function assertInlineScriptStartsNoWorker(scriptPath: string, inputPaths: readonly string[]): void {
	const worker = findWorkerEntrySource([scriptPath, ...inputPaths]);
	if (!worker) return;
	throw new Error(
		`${scriptPath} is inline, but ${worker.sourcePath} starts new ${worker.url.constructorName}(new URL(${JSON.stringify(worker.url.specifier)}, import.meta.url)): an inline script resolves import.meta.url against the page, so declare it without inline.`,
	);
}

export class FileScriptProcessor extends BaseScriptProcessor<ResolvedFileScriptAsset> {
	private readonly getHmrManager: () => IHmrManager | undefined;
	/** Source file of each classic script output, so `a.ts` and `a.js` cannot both become `a.js`. */
	private readonly classicScriptSources = new Map<string, string>();

	constructor(options: { appConfig: EcoPagesAppConfig; getHmrManager: () => IHmrManager | undefined }) {
		super(options);
		this.getHmrManager = options.getHmrManager;
	}

	private getActiveHmrManager(): IHmrManager | undefined {
		return this.getHmrManager();
	}

	private toProcessedAsset(
		dep: ResolvedFileScriptAsset,
		filepath: string,
		inputPaths: readonly string[] = [],
	): ProcessedAsset {
		return {
			filepath,
			sourceKey: dep.sourceKey,
			kind: 'script',
			position: dep.position,
			attributes: dep.attributes,
			inline: dep.inline,
			excludeFromHtml: dep.excludeFromHtml,
			requiredElementAttribute: dep.requiredElementAttribute,
			requiredElementNamesUrl: dep.requiredElementNamesUrl,
			preload: dep.preload,
			packageRole: dep.packageRole,
			groupedBundle: dep.groupedBundle,
			bundledSourceKeys: this.getBundledSourceKeys(dep, inputPaths),
		};
	}

	/**
	 * Bundles grouped file-script entries in one multi-entry Rolldown build.
	 *
	 * @remarks
	 * Output paths come from the recorded build graph, not from predicted names.
	 * HMR, inline, and unbundled entries fall back to per-file processing.
	 */
	async processGrouped(deps: ResolvedFileScriptAsset[]): Promise<ProcessedAsset[]> {
		const hmrEnabled = this.getActiveHmrManager()?.isEnabled() === true;
		const shouldBundle = deps.every((dep) => this.shouldBundle(dep));
		return this.processGroupedScripts(deps, {
			shouldBundleTogether: shouldBundle && deps.every((dep) => !dep.inline) && !hmrEnabled,
			prepareEntry: (dep) => ({
				entryName: dep.groupedBundle?.entryName ?? dep.name ?? path.parse(dep.filepath).name,
				entrypoint: dep.filepath,
			}),
			toProcessedAsset: (dep, output) => this.toProcessedAsset(dep, output.filepath, output.inputPaths),
		});
	}

	/**
	 * @remarks
	 * With HMR active, a bundled script is registered with the HMR manager, which returns its
	 * dev-transform URL; the dev transform server compiles the module when the browser requests it. In production, a `bundle: false` script is written
	 * under a hash of its bytes. In development, a non-classic `bundle: false` file inside `srcDir`
	 * is copied to its source-relative path. A classic script inside `srcDir` is compiled and written
	 * under that path with a `.js` name. A file outside `srcDir` has no such path that stays inside
	 * `dist`: an unbundled or classic script is written under a content hash, and a bundled script
	 * is emitted in `dist/client/assets` under the bundler's `[name]-[hash]` name.
	 */
	async process(dep: ResolvedFileScriptAsset): Promise<ProcessedAsset> {
		assertBrowserScriptAllowed(this.appConfig.rootDir, dep.filepath);
		const hmrManager = this.getActiveHmrManager();
		if (hmrManager?.isEnabled() && !dep.inline && this.shouldBundle(dep)) {
			return this.processWithHmr(dep, hmrManager);
		}

		const content = fileSystem.readFileSync(dep.filepath);
		if (!this.shouldBundle(dep)) {
			return this.processUnbundledScript(dep, content);
		}

		return this.processBundledScript(dep);
	}

	/**
	 * @remarks
	 * A Page module is imported by the page bootstrap and, on a client navigation, by the router, so its URL is
	 * the one an importing module gets, with the version of its source: every import resolves to one module
	 * instance, and a changed source is a new URL.
	 *
	 * The script is registered on every render, not only the first: registration resolves once the vendor graph
	 * holds every package of the script's closure, so a render after an edit that added an import sends its HTML only
	 * when the new package is built. A registration seen before costs a walk of cached readings.
	 */
	private async processWithHmr(dep: ResolvedFileScriptAsset, hmrManager: IHmrManager): Promise<ProcessedAsset> {
		const outputUrl =
			dep.hmrRole === 'page'
				? await hmrManager.registerEntrypoint(dep.filepath)
				: (await hmrManager.registerScriptEntrypoint(dep.filepath)).outputUrl;
		const srcUrl =
			dep.packageRole === 'page-module'
				? await hmrManager.resolveModuleUrl(dep.filepath, dep.filepath)
				: outputUrl;
		return {
			filepath: path.resolve(dep.filepath),
			sourceKey: dep.sourceKey,
			srcUrl,
			kind: 'script',
			position: dep.position,
			attributes: dep.attributes,
			inline: false,
			excludeFromHtml: dep.excludeFromHtml,
			requiredElementAttribute: dep.requiredElementAttribute,
			requiredElementNamesUrl: dep.requiredElementNamesUrl,
			preload: dep.preload,
			packageRole: dep.packageRole,
			groupedBundle: dep.groupedBundle,
			bundledSourceKeys: this.getBundledSourceKeys(dep),
		};
	}

	private processUnbundledScript(dep: ResolvedFileScriptAsset, content: string): ProcessedAsset {
		const outFilepath = sourceRelativeBrowserAssetPath(this.appConfig.absolutePaths.srcDir, dep.filepath);
		const output = dep.classic ? this.emitClassicScript(dep, outFilepath, content.toString()) : undefined;
		let filepath = output?.filepath;

		if (!dep.classic && !dep.inline) {
			if (outFilepath && !this.isProduction) {
				const destination = path.join(this.getAssetsDir(), outFilepath);
				assertBrowserOutputInsideDist(this.appConfig.absolutePaths.distDir, destination);
				fileSystem.copyFile(dep.filepath, destination);
				filepath = destination;
			} else {
				filepath = writeHashedBrowserAsset({
					bytes: content,
					directory: this.getAssetsDir(),
					extension: path.extname(dep.filepath) || '.js',
				});
			}
		}

		return {
			filepath,
			sourceKey: dep.sourceKey,
			content: output?.code ?? content,
			kind: 'script',
			position: dep.position,
			attributes: dep.attributes,
			inline: dep.inline,
			excludeFromHtml: dep.excludeFromHtml,
			requiredElementAttribute: dep.requiredElementAttribute,
			requiredElementNamesUrl: dep.requiredElementNamesUrl,
			preload: dep.preload,
			packageRole: dep.packageRole,
			bundledSourceKeys: this.getBundledSourceKeys(dep),
		};
	}

	private async processBundledScript(dep: ResolvedFileScriptAsset): Promise<ProcessedAsset> {
		const relativeFilepath = sourceRelativeBrowserAssetPath(this.appConfig.absolutePaths.srcDir, dep.filepath);
		const outdir = relativeFilepath
			? path.dirname(path.join(this.getAssetsDir(), relativeFilepath))
			: this.getAssetsDir();
		if (relativeFilepath) {
			assertBrowserOutputInsideDist(this.appConfig.absolutePaths.distDir, outdir);
		}
		const bundledOutput = await this.bundleScript({
			entrypoint: dep.filepath,
			outdir,
			minify: this.isProduction,
			...this.getBundlerOptions(dep),
		});

		if (dep.inline) assertInlineScriptStartsNoWorker(dep.filepath, bundledOutput.inputPaths);

		return {
			filepath: bundledOutput.filepath,
			sourceKey: dep.sourceKey,
			content: dep.inline ? fileSystem.readFileSync(bundledOutput.filepath).toString() : undefined,
			kind: 'script',
			position: dep.position,
			attributes: dep.attributes,
			inline: dep.inline,
			excludeFromHtml: dep.excludeFromHtml,
			requiredElementAttribute: dep.requiredElementAttribute,
			requiredElementNamesUrl: dep.requiredElementNamesUrl,
			preload: dep.preload,
			packageRole: dep.packageRole,
			bundledSourceKeys: this.getBundledSourceKeys(dep, bundledOutput.inputPaths),
		};
	}

	/**
	 * @remarks
	 * The output keeps the source path and name when the file is inside `srcDir`, with a TypeScript
	 * extension turned into `.js`, as a copied classic `.js` does. A file outside `srcDir` is written
	 * under a content hash in `dist/client/assets`. A second source file for the same output is rejected while
	 * the first still exists, so a last write cannot silently win.
	 *
	 * @throws When the file cannot be a classic script, or another existing file is emitted to its output.
	 */
	private emitClassicScript(
		dep: ResolvedFileScriptAsset,
		outFilepath: string | undefined,
		source: string,
	): { code: string; filepath?: string } {
		const compiled = compileClassicScript(dep.filepath, source, { minify: this.isProduction });
		if ('problem' in compiled) {
			throw new Error(`${dep.filepath} cannot be used as a classic script: it ${compiled.problem.reason}.`);
		}
		if (dep.inline) {
			return { code: compiled.code };
		}

		if (!outFilepath) {
			const filepath = writeHashedBrowserAsset({
				bytes: compiled.code,
				directory: this.getAssetsDir(),
				extension: '.js',
			});
			return { code: compiled.code, filepath };
		}

		const filepath = path.join(this.getAssetsDir(), classicScriptOutputName(outFilepath));
		assertBrowserOutputInsideDist(this.appConfig.absolutePaths.distDir, filepath);
		const other = this.classicScriptSources.get(filepath);
		if (other !== undefined && other !== dep.filepath && fileSystem.exists(other)) {
			throw new Error(`${dep.filepath} and ${other} are both emitted as ${filepath}. Rename one of them.`);
		}
		this.classicScriptSources.set(filepath, dep.filepath);
		fileSystem.write(filepath, compiled.code);
		return { code: compiled.code, filepath };
	}
}
