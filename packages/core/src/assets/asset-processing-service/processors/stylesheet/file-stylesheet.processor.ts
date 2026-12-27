import { path } from '@ecopages/file-system/path';
import { distPublicUrl } from '../../../dist-public-url.ts';
import { fileSystem } from '@ecopages/file-system';
import type { ResolvedFileStylesheetAsset, ProcessedAsset } from '../../assets.types.ts';
import { writeHashedBrowserAsset } from '../../../hashed-browser-asset.ts';
import { BaseProcessor } from '../base/base-processor.ts';
import { applyStylesheetProcessors } from './stylesheet-processor-pipeline.ts';
import { getStylesheetKinds } from '../../../../plugins/stylesheet-kinds.ts';
import {
	emitPackageStylesheetReferences,
	emitStylesheetReferences,
	preparePackageStylesheet,
	type StylesheetReferenceOutput,
} from './package-stylesheet.ts';
import { recordStylesheetReads } from './stylesheet-reads.ts';
import {
	type SourceRelativeStylesheetDirs,
	sourceRelativeStylesheetHref,
	writeSourceRelativeStylesheet,
} from './source-relative-stylesheet.ts';
import { ECO_HMR_HREF_ATTRIBUTE } from '../../../../client/navigation-attributes.ts';
import { assertBrowserScriptAllowed } from '../../../../utils/denied-browser-files.ts';

/**
 * Processes a stylesheet file through the app's Processors and writes it under `dist/client/assets`.
 *
 * @remarks
 * A package stylesheet (`fromPackage`) skips Processors (see {@link preparePackageStylesheet}) and is always
 * written under its content hash. A package CSS Module is the one exception: the Processor that scopes CSS Modules
 * scopes it, and the files it references follow the package policy (see {@link emitPackageStylesheetReferences}). The files any stylesheet's relative `url()` references name are emitted to
 * `dist/client/assets` under a content hash (see {@link emitStylesheetReferences}); a linked stylesheet names them
 * relative to where it is written, and an inline one root-relative, since a `<style>` resolves against the Page. In
 * development a stylesheet inside `srcDir` keeps its source-relative path (see {@link writeSourceRelativeStylesheet}).
 * The stylesheets the Processor inlined join `bundledSourceKeys`, so an edit to an `@import` partial evicts the
 * cached asset and the Pages that link it. In development the stylesheet and the files a package stylesheet names are
 * recorded as reads of the app (see {@link recordStylesheetReads}).
 */
export class FileStylesheetProcessor extends BaseProcessor<ResolvedFileStylesheetAsset> {
	getStyleContent = (srcUrl: string): Buffer => {
		return fileSystem.readFileAsBuffer(srcUrl);
	};

	async process(dep: ResolvedFileStylesheetAsset): Promise<ProcessedAsset> {
		assertBrowserScriptAllowed(this.appConfig.rootDir, dep.filepath);
		const directory = this.getAssetsDir();
		const distDir = this.appConfig.absolutePaths.distDir;
		const output: StylesheetReferenceOutput = {
			assetsDir: directory,
			toReference: (emitted) =>
				dep.inline
					? distPublicUrl(this.appConfig.basePath, distDir, emitted)
					: path.relative(directory, emitted),
			onRead: (file) => recordStylesheetReads(this.appConfig, [file]),
		};
		recordStylesheetReads(this.appConfig, [dep.filepath]);

		const isCssModule = getStylesheetKinds(this.appConfig).isCssModule(dep.filepath);
		if (dep.fromPackage && !isCssModule) {
			return this.toProcessedAsset(dep, preparePackageStylesheet(dep.filepath, output));
		}

		const { css, dependencies } = await applyStylesheetProcessors(
			this.appConfig,
			this.getStyleContent(dep.filepath).toString(),
			dep.filepath,
		);
		const processed =
			dependencies.length > 0
				? { ...dep, bundledSourceFilepaths: [...(dep.bundledSourceFilepaths ?? []), ...dependencies] }
				: dep;
		const sourceRelativePath =
			dep.inline || this.isProduction || dep.fromPackage
				? undefined
				: writeSourceRelativeStylesheet(this.appDirs(), dep.filepath, css);
		if (sourceRelativePath) return this.toProcessedAsset(processed, undefined, sourceRelativePath);

		const emit = dep.fromPackage ? emitPackageStylesheetReferences : emitStylesheetReferences;
		return this.toProcessedAsset(this.withHmrHref(processed), emit(css, dep.filepath, output));
	}

	/** Names the development href of an inline stylesheet on its `<style>`, so CSS HMR finds it without a `<link>`. */
	private withHmrHref(dep: ResolvedFileStylesheetAsset): ResolvedFileStylesheetAsset {
		if (!dep.inline || this.isProduction || dep.fromPackage) return dep;
		const href = sourceRelativeStylesheetHref(this.appDirs(), dep.filepath);
		return href ? { ...dep, attributes: { ...dep.attributes, [ECO_HMR_HREF_ATTRIBUTE]: href } } : dep;
	}

	private appDirs(): SourceRelativeStylesheetDirs {
		const { distDir, srcDir } = this.appConfig.absolutePaths;
		return { srcDir, distDir, basePath: this.appConfig.basePath };
	}

	/** Writes `content` under its content hash unless the stylesheet is inline or already written at `filepath`. */
	private toProcessedAsset(
		dep: ResolvedFileStylesheetAsset,
		content: string | undefined,
		filepath?: string,
	): ProcessedAsset {
		const output =
			filepath ??
			(dep.inline || content === undefined
				? undefined
				: writeHashedBrowserAsset({ bytes: content, directory: this.getAssetsDir(), extension: '.css' }));

		return {
			filepath: output,
			sourceKey: dep.sourceKey,
			content: dep.inline ? content : undefined,
			kind: 'stylesheet',
			position: dep.position,
			attributes: dep.attributes,
			inline: dep.inline,
			packageRole: dep.packageRole,
			bundledSourceKeys: this.toSourceKeys(dep.bundledSourceFilepaths),
		};
	}
}
