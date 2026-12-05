import { contentHash } from '../utils/content-hash.ts';
import { getBuildEntryOutput } from '../build/build-graph.ts';
import { assertBuildSucceeded } from '../build/build-log.ts';
import { createRequire } from 'node:module';
import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { parseModuleSource } from '../cache/module-parse-cache.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import { RESOLVED_ASSETS_DIR } from '../constants.ts';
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
import { isProductionRuntime } from '../utils/runtime.ts';
import { compileHtmlPage, compileHtmlShell, type HtmlAssetDeclaration } from './html-page-template.ts';

type ModuleScriptBuild = {
	fingerprint: string;
	files: string[];
	urls: Promise<ReadonlyMap<string, string>>;
};

export type HtmlPageModuleScriptBuildInputs = {
	htmlFiles: string[];
	scripts: string[];
	files: string[];
	fingerprint: string;
};

/**
 * Per-app HTML Page module-script build and scan state owned by {@link AppRuntime}.
 */
export type HtmlPageModuleScriptState = {
	build: ModuleScriptBuild | null;
	scans: Map<string, ModuleScriptScan>;
};

export function createHtmlPageModuleScriptState(): HtmlPageModuleScriptState {
	return {
		build: null,
		scans: new Map(),
	};
}

/**
 * Returns the URL of every `<script type="module">` of every HTML Page and the Html shell, keyed
 * by the real path of the script file.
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

	const inputs = collectHtmlPageModuleScriptBuildInputs(appConfig);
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

/** Collects the HTML module-script files for the production app browser build. */
export function collectHtmlPageModuleScriptBuildInputs(appConfig: EcoPagesAppConfig): HtmlPageModuleScriptBuildInputs {
	const htmlFiles = listHtmlFiles(appConfig);
	const moduleScripts = htmlFiles.flatMap((file) =>
		collectFileAssets(appConfig, file).flatMap((asset) => (asset.kind === 'module-script' ? [asset.filepath] : [])),
	);
	const scans = [...new Set(moduleScripts)].map((script) => ({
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

/** Reuses URLs emitted by the app-wide production browser build. */
export function setPrebuiltHtmlPageModuleScriptUrls(
	appConfig: EcoPagesAppConfig,
	urls: ReadonlyMap<string, string>,
): void {
	installPrebuiltUrls(appConfig, collectHtmlPageModuleScriptBuildInputs(appConfig), urls);
}

/**
 * Reuses the URLs a build recorded by source key, for the module scripts the HTML Pages name now.
 *
 * @remarks
 * `ecopages start` reads the HTML Pages and finds their module scripts, a linked package's included, so it keys
 * each script it finds and needs no record of where the build saw it.
 */
export function restorePrebuiltHtmlPageModuleScriptUrls(
	appConfig: EcoPagesAppConfig,
	urlsByKey: ReadonlyMap<string, string>,
): void {
	const inputs = collectHtmlPageModuleScriptBuildInputs(appConfig);
	const { sourceKeys } = requireAppRuntime(appConfig);
	const urls = new Map(
		inputs.scripts.flatMap((script) => {
			const url = urlsByKey.get(sourceKeys.key(script));
			return url === undefined ? [] : [[script, url] as const];
		}),
	);
	installPrebuiltUrls(appConfig, inputs, urls);
}

function installPrebuiltUrls(
	appConfig: EcoPagesAppConfig,
	inputs: HtmlPageModuleScriptBuildInputs,
	urls: ReadonlyMap<string, string>,
): void {
	requireAppRuntime(appConfig).htmlPageModuleScripts.build = {
		fingerprint: inputs.fingerprint,
		files: inputs.files,
		urls: Promise.resolve(new Map(urls)),
	};
}

/** Returns the URLs installed by the app-wide browser build, if it has run. */
export async function getPrebuiltHtmlPageModuleScriptUrls(
	appConfig: EcoPagesAppConfig,
): Promise<ReadonlyMap<string, string>> {
	const build = requireAppRuntime(appConfig).htmlPageModuleScripts.build;
	return build ? await build.urls : new Map();
}

const SCRIPT_FILE = /\.[cm]?[jt]sx?$/;

type StylesheetImport = { importer: string; stylesheet: string };

type ModuleScriptScan = { files: string[]; stylesheetImport?: StylesheetImport; fingerprint: string };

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
	const entry = { source: specifier, start: 0, end: 0, bindings: [], sideEffectOnly: true, attributed: false };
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

function listHtmlFiles(appConfig: EcoPagesAppConfig): string[] {
	const { pagesDir, htmlTemplatePath } = appConfig.absolutePaths;
	const pages = fileSystem.exists(pagesDir)
		? fileSystem
				.readdir(pagesDir, { recursive: true })
				.map((entry) => entry.name)
				.filter((name) => name.endsWith('.html') && !isPrivatePath(name))
				.map((name) => path.join(pagesDir, name))
				.sort()
		: [];
	return htmlTemplatePath?.endsWith('.html') && fileSystem.exists(htmlTemplatePath)
		? [htmlTemplatePath, ...pages]
		: pages;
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
 * Returns the HTML files, Pages and the `html.html` shell, whose stylesheet or script tags load
 * `filepath`, other than `exclude`.
 *
 * @remarks
 * Compiles every HTML file, so the renderer calls it only to word a development warning.
 */
export function findHtmlFilesLoading(appConfig: EcoPagesAppConfig, filepath: string, exclude: string): string[] {
	return listHtmlFiles(appConfig).filter(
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

	const urls = new Map<string, string>();
	for (const script of scripts) {
		const output = getBuildEntryOutput(result, script, appConfig.rootDir);
		if (output) urls.set(fileSystem.realpath(script), `/${path.relative(distDir, output)}`);
	}
	return urls;
}
