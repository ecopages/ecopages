import { contentHash } from '../utils/content-hash.ts';
import { getBuildEntryOutput } from '../build/build-graph.ts';
import { assertBuildSucceeded } from '../build/build-log.ts';
import { createRequire } from 'node:module';
import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { parseModuleSource } from '../cache/module-parse-cache.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import { RESOLVED_ASSETS_DIR } from '../constants.ts';
import { distPublicUrl } from '../assets/dist-public-url.ts';
import { getStylesheetKinds, type StylesheetKinds } from '../plugins/stylesheet-kinds.ts';
import { isCssImport, isDeliveredStylesheetImport } from '../plugins/component-import-discovery.ts';
import { stripsSideEffectStylesheetImports } from '../plugins/eco-component-meta-plugin.ts';
import {
	isBarePackageImportSpecifier,
	loadTsconfigPathPrefixes,
	resolveProjectModulePath,
} from '../plugins/tsconfig-import-resolver.ts';
import { BrowserBundleService } from '../assets/browser-bundle.service.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { isPrivatePath } from '../utils/file-roles.ts';
import { findIntegrationForFile } from '../plugins/find-integration-for-file.ts';
import { HTML_PAGES_INTEGRATION_NAME } from './html-page-module.ts';
import { isProductionRuntime } from '../utils/runtime.ts';
import { compileHtmlPage, compileHtmlShell, type HtmlAssetDeclaration } from './html-page-template.ts';
import {
	installPrebuiltUrls,
	type ModuleScriptBuild,
	type ModuleScriptScan,
	type StylesheetImport,
} from './html-page-module-script-state.ts';

export type HtmlPageModuleScriptBuildInputs = {
	htmlFiles: string[];
	scripts: string[];
	files: string[];
	fingerprint: string;
};

/**
 * Returns the Site Path of the output of every `<script type="module">` of every HTML file the app loads
 * ({@link listHtmlFiles}), by the source key of the script file. The renderer adds the Base Path as it emits one.
 *
 * @remarks
 * All of them are built in one multi-entry build with code splitting, as Vite and Astro build the
 * pages of a site together. A module several scripts import, on one Page, in the shell, or on
 * different Pages, packages included, is then one chunk with one URL and runs once, and a script
 * keeps its URL on every Page, so the browser router does not run it again after a client
 * navigation. Separate builds each inline such a module, or name its chunk after their other
 * entries.
 *
 * Production builds once. Otherwise the build is reused while the HTML files, the scripts they
 * reference, and the local modules {@link scanModuleScript} visits from them keep their contents;
 * an edit to a package is not detected. An HTML file that
 * does not compile is left out, so only its own render fails. A script that imports a stylesheet
 * is left out too, so only the HTML files that load it fail. A script that does not build fails
 * the whole build, so every HTML Page with a module script fails to render; a failed build is not
 * kept, so the next render builds again.
 */
export function getHtmlPageModuleScriptUrls(appConfig: EcoPagesAppConfig): Promise<ReadonlyMap<string, string>> {
	const state = requireAppRuntime(appConfig).htmlPageModuleScripts;
	const previous = state.build;
	if (previous && isProductionRuntime()) {
		return previous.urls;
	}

	const inputs = collectHtmlPageModuleScriptBuildInputs(appConfig, state.compiledFiles);
	if (previous && previous.fingerprint === inputs.fingerprint) {
		return previous.urls;
	}

	const build: ModuleScriptBuild = {
		fingerprint: inputs.fingerprint,
		files: inputs.files,
		urls: buildModuleScripts(appConfig, inputs.scripts),
	};
	state.build = build;
	build.urls.catch(() => {
		if (state.build === build) state.build = null;
	});
	return build.urls;
}

/**
 * Collects the module scripts one build covers, and the files whose contents decide whether it is still current.
 *
 * @param appFiles - The HTML files the app loads besides the shell and the Pages: the server modules of a production
 * build, or the files development has compiled.
 */
export function collectHtmlPageModuleScriptBuildInputs(
	appConfig: EcoPagesAppConfig,
	appFiles: Iterable<string>,
): HtmlPageModuleScriptBuildInputs {
	const htmlFiles = listHtmlFiles(appConfig, appFiles);
	const moduleScripts = htmlFiles.flatMap((file) =>
		collectFileAssets(appConfig, file).flatMap((asset) => (asset.kind === 'module-script' ? [asset.filepath] : [])),
	);
	const scans = dedupeBySourceKey(appConfig, moduleScripts).map((script) => ({
		script,
		...scanModuleScript(appConfig, script),
	}));
	const files = [...new Set(scans.flatMap((scan) => scan.files))];
	return {
		htmlFiles,
		scripts: scans.flatMap((scan) => (scan.stylesheetImport ? [] : [scan.script])),
		files,
		fingerprint: fingerprint([...htmlFiles, ...files], appConfig.rootDir),
	};
}

/** Reuses URLs, by source key, emitted by the app-wide production browser build from `inputs`. */
export function setPrebuiltHtmlPageModuleScriptUrls(
	appConfig: EcoPagesAppConfig,
	inputs: HtmlPageModuleScriptBuildInputs,
	urlsByKey: ReadonlyMap<string, string>,
): void {
	installPrebuiltUrls(appConfig, { fingerprint: inputs.fingerprint, files: inputs.files }, urlsByKey);
}

const SCRIPT_FILE = /\.[cm]?[jt]sx?$/;

/** The fields of an import or export statement the scan reads from the parsed program. */
type ModuleStatement = {
	type: string;
	source?: { value: string } | null;
	specifiers?: Array<{ importKind?: string; exportKind?: string }>;
	importKind?: string;
	exportKind?: string;
	exported?: unknown;
};

function isTypeOnly(statement: ModuleStatement): boolean {
	const specifiers = statement.specifiers ?? [];
	return (
		statement.importKind === 'type' ||
		statement.exportKind === 'type' ||
		(specifiers.length > 0 &&
			specifiers.every((entry) => entry.importKind === 'type' || entry.exportKind === 'type'))
	);
}

function bindsNothing(statement: ModuleStatement): boolean {
	return statement.type === 'ExportAllDeclaration' ? !statement.exported : (statement.specifiers ?? []).length === 0;
}

function resolvePackageFile(importer: string, specifier: string): string | undefined {
	try {
		return path.fromNative(createRequire(importer).resolve(specifier));
	} catch {
		return undefined;
	}
}

/** The stylesheet an import names, by its resolved path or, when it does not resolve, its specifier. */
function stylesheetPath(
	appConfig: EcoPagesAppConfig,
	kinds: StylesheetKinds,
	importer: string,
	specifier: string,
	resolved: string | undefined,
): string | undefined {
	const target =
		resolved ??
		(isBarePackageImportSpecifier(specifier, appConfig.rootDir)
			? resolvePackageFile(importer, specifier)
			: undefined) ??
		specifier;
	return kinds.isStylesheet(target) ? target : undefined;
}

/**
 * Whether the component meta transform moves the side-effect import of a package specifier into Component
 * Dependencies, by the rule it applies.
 *
 * @remarks
 * An import the transform would refuse is reported here instead.
 */
function deliversPackageStylesheet(
	appConfig: EcoPagesAppConfig,
	kinds: StylesheetKinds,
	importer: string,
	specifier: string,
): boolean {
	const entry = {
		source: specifier,
		start: 0,
		end: 0,
		bindings: [],
		namespace: false,
		sideEffectOnly: true,
		attributed: false,
	};
	try {
		return isDeliveredStylesheetImport(
			entry,
			importer,
			appConfig.rootDir,
			loadTsconfigPathPrefixes(appConfig.rootDir),
			kinds,
		);
	} catch {
		return false;
	}
}

/**
 * Returns the first side-effect stylesheet import of `file`, or the local modules it imports.
 */
function readModuleImports(
	appConfig: EcoPagesAppConfig,
	file: string,
): { stylesheet?: string; dependencies: string[] } {
	const source = fileSystem.readFileSync(file);
	const { program, module } = parseModuleSource(file, source);
	const stripped = stripsSideEffectStylesheetImports(appConfig, file, source);
	const kinds = getStylesheetKinds(appConfig);
	const resolve = (specifier: string) =>
		resolveProjectModulePath(appConfig.rootDir, file, specifier, { preserveBarrel: true });
	const dependencies: string[] = [];

	for (const statement of program.body as unknown as ModuleStatement[]) {
		const specifier = statement.source?.value;
		if (!specifier || isTypeOnly(statement)) continue;
		const resolved = resolve(specifier);
		if (bindsNothing(statement)) {
			const stylesheet = stylesheetPath(appConfig, kinds, file, specifier, resolved);
			const strippedByTransform =
				stripped &&
				statement.type === 'ImportDeclaration' &&
				(resolved === undefined
					? deliversPackageStylesheet(appConfig, kinds, file, specifier)
					: isCssImport(specifier, kinds));
			if (stylesheet && !strippedByTransform) return { stylesheet, dependencies };
		}
		if (resolved) dependencies.push(resolved);
	}
	for (const { moduleRequest } of module.dynamicImports) {
		const literal = /^(['"`])([^'"`$]*)\1$/.exec(source.slice(moduleRequest.start, moduleRequest.end));
		const resolved = literal ? resolve(literal[2]!) : undefined;
		if (resolved) dependencies.push(resolved);
	}
	return { dependencies };
}

/**
 * Finds a side-effect stylesheet import, such as `import './styles.css'`, `import 'swiper/css'`,
 * or `export * from './styles.css'`, in `script` or a local module it imports, statically or
 * dynamically, and lists the files it visited.
 *
 * @remarks
 * Such an import never reaches the Page: the PostCSS Processor turns the file into a module that
 * exports the CSS as a string, and without a CSS Processor the bundler rejects it. An import that
 * binds that string, as `import styles from './styles.css'`, is left alone; without a CSS
 * Processor it still fails the build. Type-only imports are not followed, and imports the
 * component meta transform moves into Component Dependencies are not reported.
 *
 * Relative and tsconfig-alias imports are followed; packages are not scanned, but a side-effect
 * import of a package stylesheet is reported, except in a module with an `eco.*()` declaration,
 * which moves it into its Dependencies. The result is kept while the visited files keep
 * their contents. The scan stops at the first stylesheet import, so the visited
 * files then include every file whose edit can remove it.
 */
export function scanModuleScript(
	appConfig: EcoPagesAppConfig,
	script: string,
): { files: string[]; stylesheetImport?: StylesheetImport } {
	const entry = path.resolve(script);
	const cache = requireAppRuntime(appConfig).htmlPageModuleScripts.scans;
	const previous = cache.get(entry);
	if (previous && previous.fingerprint === fingerprint(previous.files, appConfig.rootDir)) return previous;

	const visited = new Set<string>();
	const visit = (file: string): StylesheetImport | undefined => {
		if (visited.has(file)) return undefined;
		visited.add(file);
		if (!SCRIPT_FILE.test(file) || !fileSystem.exists(file)) return undefined;

		const { stylesheet, dependencies } = readModuleImports(appConfig, file);
		if (stylesheet) return { importer: file, stylesheet };
		for (const dependency of dependencies) {
			const found = visit(dependency);
			if (found) return found;
		}
		return undefined;
	};
	const stylesheetImport = visit(entry);
	const files = [...visited];
	const scan: ModuleScriptScan = { files, stylesheetImport, fingerprint: fingerprint(files, appConfig.rootDir) };
	cache.set(entry, scan);
	return scan;
}

/** The first path of each file: a file reached by two paths, as through a link, has one source key. */
function dedupeBySourceKey(appConfig: EcoPagesAppConfig, files: readonly string[]): string[] {
	const { sourceKeys } = requireAppRuntime(appConfig);
	const byKey = new Map<string, string>();
	for (const file of files) {
		const key = sourceKeys.find(file) ?? file;
		if (!byKey.has(key)) byKey.set(key, file);
	}
	return [...byKey.values()];
}

/**
 * The HTML files HTML Pages owns that the app loads: the Html shell, the Pages and `appFiles`, which holds the
 * `.html` views.
 *
 * @remarks
 * The pages directory is listed too, so in development a Page keeps its script URLs before its first request.
 * Another Integration may own `.html` files, which are left to it. The shell comes first, then the pages directory,
 * so a file keeps the path it is routed by, and each group is sorted, so the order does not depend on which file was
 * requested first.
 */
function listHtmlFiles(appConfig: EcoPagesAppConfig, appFiles: Iterable<string>): string[] {
	const { pagesDir, htmlTemplatePath } = appConfig.absolutePaths;
	const pages = fileSystem.exists(pagesDir)
		? fileSystem
				.readdir(pagesDir, { recursive: true })
				.map((entry) => entry.name)
				.filter((name) => name.endsWith('.html') && !isPrivatePath(name))
				.map((name) => path.join(pagesDir, name))
		: [];
	const shell = htmlTemplatePath?.endsWith('.html') ? [htmlTemplatePath] : [];
	const owned = [...shell, ...pages.sort(), ...[...appFiles].sort()].filter(
		(file) =>
			findIntegrationForFile(appConfig.integrations, file)?.name === HTML_PAGES_INTEGRATION_NAME &&
			fileSystem.exists(file),
	);
	return dedupeBySourceKey(appConfig, owned);
}

function fingerprint(files: string[], rootDir: string): string {
	return files
		.map((file) => {
			const relativePath = path.relative(rootDir, file);
			if (!fileSystem.exists(file)) return `${relativePath}:missing`;
			return `${relativePath}:${contentHash(fileSystem.readFileSync(file))}`;
		})
		.join('\n');
}

function collectFileAssets(appConfig: EcoPagesAppConfig, file: string): HtmlAssetDeclaration[] {
	const options = { srcDir: appConfig.absolutePaths.srcDir };
	const source = fileSystem.readFileSync(file);
	try {
		const template =
			file === appConfig.absolutePaths.htmlTemplatePath
				? compileHtmlShell(file, source, options)
				: compileHtmlPage(file, source, options);
		return template.assets;
	} catch {
		return [];
	}
}

/**
 * Returns the HTML files the app loads ({@link listHtmlFiles}) whose stylesheet or script tags load
 * `filepath`, other than `exclude`.
 *
 * @remarks
 * Compiles every HTML file, so the renderer calls it only to word a development warning.
 */
export function findHtmlFilesLoading(appConfig: EcoPagesAppConfig, filepath: string, exclude: string): string[] {
	const { compiledFiles } = requireAppRuntime(appConfig).htmlPageModuleScripts;
	return listHtmlFiles(appConfig, compiledFiles).filter(
		(file) =>
			file !== exclude &&
			collectFileAssets(appConfig, file).some(
				(asset) => asset.kind !== 'inline-style' && asset.kind !== 'preload' && asset.filepath === filepath,
			),
	);
}

/**
 * @remarks
 * Entries are named after their path in the source directory, so a script keeps the
 * `/assets/pages/counter-[hash].js` shape it has when built on its own; a name already taken, as
 * by `a.ts` beside `a.js`, gets a `-2`, `-3`, ... suffix.
 */
async function buildModuleScripts(
	appConfig: EcoPagesAppConfig,
	referencedScripts: string[],
): Promise<ReadonlyMap<string, string>> {
	const scripts = referencedScripts.filter((script) => fileSystem.exists(script));
	if (scripts.length === 0) {
		return new Map();
	}

	const { srcDir, distDir } = appConfig.absolutePaths;
	const entrypoints = new Map<string, string>();
	for (const script of scripts) {
		const baseName = path
			.relative(srcDir, script)
			.split('/')
			.join('/')
			.replace(/\.[^./]+$/, '');
		let name = baseName;
		for (let suffix = 2; entrypoints.has(name); suffix++) name = `${baseName}-${suffix}`;
		entrypoints.set(name, script);
	}

	const result = await new BrowserBundleService(appConfig).bundle({
		lane: 'build',
		entrypoints: Object.fromEntries(entrypoints),
		outdir: path.join(distDir, RESOLVED_ASSETS_DIR),
		root: appConfig.rootDir,
		splitting: true,
		naming: '[name]-[hash].[ext]',
		minify: isProductionRuntime(),
	});
	assertBuildSucceeded(result, '[ecopages] Could not build the HTML Page module scripts');

	if (isProductionRuntime()) {
		for (const { path: output } of result.outputs) {
			if (output.endsWith('.js')) fileSystem.gzipFile(output);
		}
	}

	const { sourceKeys } = requireAppRuntime(appConfig);
	const urls = new Map<string, string>();
	for (const script of scripts) {
		const output = getBuildEntryOutput(result, script, appConfig.rootDir);
		if (output) urls.set(sourceKeys.key(script), distPublicUrl('', distDir, output));
	}
	return urls;
}
