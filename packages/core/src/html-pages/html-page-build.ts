import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { parseModuleSource } from '../cache/module-parse-cache.ts';
import type { ComponentIdentity } from '../eco/component-identity.ts';
import { appLogger } from '../global/app-logger.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import { assertBrowserScriptAllowed } from '../utils/denied-browser-files.ts';
import type { SourceKeys } from '../utils/source-key.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { EcoPageFile } from '../types/contracts.ts';
import { contentHash } from '../utils/content-hash.ts';
import { isDevelopmentRuntime } from '../utils/runtime.ts';
import { assertClassicScriptFile } from './html-page-classic-script.ts';
import { assembleHtmlPageFile, HTML_PAGES_INTEGRATION_NAME } from './html-page-module.ts';
import { findHtmlFilesLoading, getHtmlPageModuleScriptUrls, scanModuleScript } from './html-page-module-scripts.ts';
import { compileHtmlPage, compileHtmlShell, type HtmlTemplate } from './html-page-template.ts';

/**
 * The HTML Page work that parses, compiles or bundles source, which the build and dev supply through
 * `BuildRuntime.htmlPages`.
 *
 * @remarks
 * HTML Page serve code (`HtmlPagesPlugin`, `HtmlPageRenderer`) reaches it only outside a sealed start, so a start
 * loads no parser, resolver or bundler for HTML Pages.
 */
export type HtmlPageBuild = {
	/** Compiles one HTML Page or the `html.html` shell into its module ({@link loadHtmlPageModule}). */
	loadModule(filePath: string): EcoPageFile;
	/** The URL of each HTML Page module script by source key, from one build of all of them. */
	moduleScriptUrls(): Promise<ReadonlyMap<string, string>>;
	/** Rejects a module script that imports a stylesheet ({@link assertNoStylesheetImport}). */
	assertNoStylesheetImport(file: string, reference: string, script: string): void;
	/** The HTML files other than `exclude` that load `filepath`, for a development warning. */
	findHtmlFilesLoading(filepath: string, exclude: string): string[];
};

export function createHtmlPageBuild(appConfig: EcoPagesAppConfig): HtmlPageBuild {
	return {
		loadModule: (filePath) => loadHtmlPageModule(appConfig, filePath),
		moduleScriptUrls: () => getHtmlPageModuleScriptUrls(appConfig),
		assertNoStylesheetImport: (file, reference, script) =>
			assertNoStylesheetImport(appConfig, file, reference, script),
		findHtmlFilesLoading: (filepath, exclude) => findHtmlFilesLoading(appConfig, filepath, exclude),
	};
}

/**
 * Throws when an inline module script imports a relative specifier, statically, by re-export, or
 * by a dynamic `import()` of a string literal.
 *
 * @remarks
 * The error replaces bundling the script: the inline content-script path builds each script
 * alone, from a file outside the source directory, so a relative import would resolve against
 * the wrong directory, and a module it shares with the Page's module scripts would be a second
 * copy that runs again.
 */
function assertNoRelativeImport(file: string, content: string): void {
	const { module } = parseModuleSource(`${file}.inline-module.js`, content);
	const specifiers = [
		...module.staticImports.map((entry) => entry.moduleRequest.value),
		...module.staticExports.flatMap((entry) =>
			entry.entries.map((exported) => exported.moduleRequest?.value ?? ''),
		),
		...module.dynamicImports.map(
			({ moduleRequest }) =>
				/^(['"`])([^'"`$]*)\1$/.exec(content.slice(moduleRequest.start, moduleRequest.end))?.[2] ?? '',
		),
	];
	const specifier = specifiers.find((candidate) => /^\.{1,2}\//.test(candidate));
	if (specifier) {
		throw new Error(
			`[ecopages] ${file}: an inline <script type="module"> imports "${specifier}", which the browser would resolve against the route URL. Move the code to a file and load it with <script type="module" src="...">, so it is built with the Page's other module scripts.`,
		);
	}
}

function keyHtmlTemplateAssets(keys: SourceKeys, template: HtmlTemplate): HtmlTemplate {
	const assets = template.assets.map((asset) => {
		if (asset.kind === 'inline-style') {
			const originKey = keys.find(`${template.file}.css`);
			return originKey === undefined ? asset : { ...asset, originKey };
		}
		if (!('filepath' in asset)) return asset;
		const key = keys.find(asset.filepath);
		return key === undefined ? asset : { ...asset, key };
	});
	return { ...template, assets };
}

/**
 * Builds the module for one HTML Page or the `html.html` shell, rejecting what the build rejects.
 *
 * @remarks
 * HTML files are compiled in-process instead of through a bundler loader, so
 * Bun and Node load them identically. Rendering needs the
 * owning renderer's asset pipeline, so calling a component directly throws.
 * The identity names the file by its source key, as the component meta transform names a Component's.
 *
 * This is the build's preparation of the file: it rejects a script or stylesheet that leads to a denied file, an inline module script with a relative import and a
 * classic script that cannot be one, naming the HTML file. `ecopages build` records the result
 * (`serializeHtmlPageModule`), which a sealed start reads without checking again. A classic script that does not
 * exist is left to the render, which names it as missing.
 */
export function loadHtmlPageModule(appConfig: EcoPagesAppConfig, filePath: string): EcoPageFile {
	const { sourceKeys } = requireAppRuntime(appConfig);
	const file = sourceKeys.toRootSpelledPath(filePath);
	const source = fileSystem.readFileSync(file);
	const sourceHash = BigInt(`0x${contentHash(source, 16)}`).toString(36);
	const warningState = requireAppRuntime(appConfig).htmlPageWarnings;
	const options = {
		srcDir: appConfig.absolutePaths.srcDir,
		warn:
			isDevelopmentRuntime() && warningState.warnedSourceHashes.get(file) !== sourceHash
				? (message: string) => appLogger.warn(message)
				: undefined,
		checkInlineModuleScript: assertNoRelativeImport,
	};
	warningState.warnedSourceHashes.set(file, sourceHash);
	const isShell = file === appConfig.absolutePaths.htmlTemplatePath;
	const template = keyHtmlTemplateAssets(
		sourceKeys,
		isShell ? compileHtmlShell(file, source, options) : compileHtmlPage(file, source, options),
	);
	for (const asset of template.assets) {
		if (asset.kind !== 'inline-style' && asset.kind !== 'preload') {
			assertBrowserScriptAllowed(appConfig.rootDir, asset.filepath);
		}
		if (asset.kind === 'classic-script' && fileSystem.exists(asset.filepath)) {
			assertClassicScriptFile(file, asset.reference, asset.filepath);
		}
	}
	const key = sourceKeys.key(file);
	const identity: ComponentIdentity = {
		id: BigInt(`0x${contentHash(key, 16)}`).toString(36),
		file: key,
		integration: HTML_PAGES_INTEGRATION_NAME,
	};
	requireAppRuntime(appConfig).htmlPageModuleScripts.compiledFiles.add(file);
	return assembleHtmlPageFile(template, identity);
}

/**
 * Rejects a module script that imports a stylesheet, naming the HTML file and the stylesheet.
 *
 * @remarks
 * Without HMR, the shared build leaves such a script out, so the renderer calls this only for a script with
 * no output there. Paths in the error are relative to the app root. A `<link>` must point inside
 * the source directory, so a stylesheet outside it, as in a package, has to be copied there.
 */
function assertNoStylesheetImport(appConfig: EcoPagesAppConfig, file: string, reference: string, script: string): void {
	const found = scanModuleScript(appConfig, script).stylesheetImport;
	if (!found) return;
	const real = (target: string) => (fileSystem.exists(target) ? fileSystem.realpath(target) : target);
	const rootDir = real(appConfig.rootDir);
	const show = (target: string) => (path.isAbsolute(target) ? path.relative(rootDir, real(target)) : target);
	const stylesheet = real(found.stylesheet);
	const through = found.importer === path.resolve(script) ? '' : ` through ${show(found.importer)}`;
	const srcDir = real(appConfig.absolutePaths.srcDir);
	const href = path
		.relative(path.dirname(real(file)), stylesheet)
		.split('/')
		.join('/');
	const fix = stylesheet.startsWith(`${srcDir}/`)
		? `Load it with <link rel="stylesheet" href="${href.startsWith('../') ? href : `./${href}`}"> in ${show(file)} instead.`
		: `A <link> cannot point outside ${show(srcDir)}, so copy the stylesheet under ${show(srcDir)} and link it from ${show(file)} instead.`;
	throw new Error(
		`[ecopages] ${show(file)}: "${reference}" imports ${show(stylesheet)}${through}, which a module script cannot add to the Page. ${fix}`,
	);
}
