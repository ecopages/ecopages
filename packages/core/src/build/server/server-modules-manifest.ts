import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import type { SourceKeys } from '../../utils/source-key.ts';
import { getServerBundleOutputPaths } from '../server-bundle-deploy-manifest.ts';
import { toRootRelativePath } from '../../utils/root-relative-path.ts';

export const SERVER_MODULES_MANIFEST_FILENAME = 'server-modules.json';

/**
 * Maps each server entry's source key (`toSourceKey`) to its emitted module, relative to
 * {@link ProductionServerModulesManifest.outdir}.
 */
export type ProductionServerModulesManifest = {
	outdir: string;
	buildId?: string;
	modules: Record<string, string>;
	/** Source keys of the views the server entry or Endpoint files imported, which `ctx.render` may prepare (see `createServerGraphPlugins`). */
	views?: string[];
	/** Export names of Components reachable from `app.ts` or Endpoints, by source key. */
	partials?: Record<string, string[]>;
	/** See {@link ServerModulesManifestFile.templates}. */
	templates?: Record<string, RecordedTemplate>;
};

/** A template the build emitted: its path relative to the root, and the source key its module is mapped by. */
export type RecordedTemplate = { filePath: string; sourceKey: string };

/**
 * The format of `server-modules.json`. Version 4 records the Component exports that provide partials. Version 3 records the templates the build emitted (`templates`), which a start
 * takes instead of reading the source tree. Version 2 keyed sources by `toSourceKey`, a source outside the root by its
 * package; the earlier unversioned file keyed it by a path climbing out of the root.
 */
const SERVER_MODULES_MANIFEST_VERSION = 4;

type ServerModulesManifestFile = {
	version: typeof SERVER_MODULES_MANIFEST_VERSION;
	buildId?: string;
	modules: Record<string, string>;
	views?: string[];
	partials?: Record<string, string[]>;
	/**
	 * The Html template (`html`) and error-page templates (`404`, ...) the build emitted, by name, each with the path
	 * relative to the root the build's config chose and its source key, so a production start takes the same ones and
	 * keys their modules without reading the source tree.
	 */
	templates: Record<string, RecordedTemplate>;
};

export function getServerModulesManifestPath(outdir: string): string {
	return path.join(outdir, SERVER_MODULES_MANIFEST_FILENAME);
}

/**
 * Writes the production server-modules map beside the emitted modules.
 */
export function writeProductionServerModulesManifest(manifest: ProductionServerModulesManifest): void {
	fileSystem.ensureDir(manifest.outdir);
	const payload: ServerModulesManifestFile = {
		version: SERVER_MODULES_MANIFEST_VERSION,
		...(manifest.buildId ? { buildId: manifest.buildId } : {}),
		modules: manifest.modules,
		...(manifest.views?.length ? { views: manifest.views } : {}),
		...(manifest.partials && Object.keys(manifest.partials).length ? { partials: manifest.partials } : {}),
		templates: manifest.templates ?? {},
	};
	fileSystem.write(getServerModulesManifestPath(manifest.outdir), `${JSON.stringify(payload, null, '\t')}\n`);
}

/**
 * The templates the build of the server graph in `serverDir` emitted ({@link ServerModulesManifestFile.templates}),
 * before the app runtime exists, or `undefined` when this version of Ecopages wrote no map there.
 */
export function readProductionServerTemplates(serverDir: string): Record<string, RecordedTemplate> | undefined {
	return readProductionServerModulesFile(serverDir)?.templates;
}

/**
 * The templates of `appConfig` that `modules` holds a compiled module for, by name
 * ({@link ServerModulesManifestFile.templates}).
 *
 * @remarks
 * A candidate with no file emitted no module, and is not keyed: an optional template may name a folder no key reaches.
 */
export function collectEmittedTemplates(
	appConfig: EcoPagesAppConfig,
	modules: Readonly<Record<string, string>>,
): Record<string, RecordedTemplate> {
	const { sourceKeys } = requireAppRuntime(appConfig);
	const { htmlTemplatePath, errorPageTemplatePaths } = appConfig.absolutePaths;
	const templates: Record<string, RecordedTemplate> = {};
	for (const [name, templatePath] of [['html', htmlTemplatePath], ...Object.entries(errorPageTemplatePaths ?? {})]) {
		if (!templatePath || !fileSystem.exists(templatePath)) continue;
		const sourceKey = sourceKeys.key(templatePath);
		if (!(sourceKey in modules)) continue;
		templates[name] = { filePath: toRootRelativePath(appConfig.rootDir, templatePath), sourceKey };
	}
	return templates;
}

/** The parsed `server-modules.json` in `outdir`, of any format version, or `undefined` when there is no readable map. */
function readServerModulesPayload(outdir: string): Partial<ServerModulesManifestFile> | undefined {
	const manifestPath = getServerModulesManifestPath(outdir);
	if (!fileSystem.exists(manifestPath)) {
		return undefined;
	}
	try {
		const payload = JSON.parse(
			fileSystem.readFileSync(manifestPath).toString(),
		) as Partial<ServerModulesManifestFile> | null;
		return payload?.modules && typeof payload.modules === 'object' ? payload : undefined;
	} catch {
		return undefined;
	}
}

/**
 * The map in `outdir`, when this version of Ecopages wrote it.
 *
 * @remarks
 * A map another version wrote is no record: config loading, development and the build go on without it, and the
 * build replaces it. Only a production start, which has no other source of modules, fails on it
 * ({@link requireProductionServerModules}).
 */
function readProductionServerModulesFile(outdir: string): ServerModulesManifestFile | undefined {
	const payload = readServerModulesPayload(outdir);
	return payload?.version === SERVER_MODULES_MANIFEST_VERSION && hasTemplates(payload)
		? (payload as ServerModulesManifestFile)
		: undefined;
}

/** Whether `payload` holds the template map its format requires, each template a path and a source key. */
function hasTemplates(payload: Partial<ServerModulesManifestFile>): boolean {
	const { templates } = payload;
	return isPlainRecord(templates) && Object.values(templates).every(isRecordedTemplate);
}

function isRecordedTemplate(value: unknown): value is RecordedTemplate {
	return isPlainRecord(value) && typeof value.filePath === 'string' && typeof value.sourceKey === 'string';
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Returns the production server-modules map for this app, loading it from
 * `dist/server/server-modules.json` when this process has not emitted one.
 */
export function loadProductionServerModules(appConfig: EcoPagesAppConfig): ProductionServerModulesManifest | undefined {
	const runtime = requireAppRuntime(appConfig);
	if (runtime.productionServerModules) {
		return runtime.productionServerModules;
	}

	const { serverOutdir } = getServerBundleOutputPaths(appConfig);
	const payload = readProductionServerModulesFile(serverOutdir);
	if (!payload) {
		return undefined;
	}

	const manifest: ProductionServerModulesManifest = {
		outdir: serverOutdir,
		buildId: payload.buildId,
		modules: payload.modules,
		views: payload.views,
		partials: payload.partials,
		templates: payload.templates,
	};
	runtime.productionServerModules = manifest;
	return manifest;
}

/**
 * Absolute paths of the views the server entry or Endpoint files imported, from the emitted server graph.
 *
 * @remarks
 * For the build that emitted the graph, which keyed every view and so resolves each key.
 */
export function getServerGraphViewPaths(appConfig: EcoPagesAppConfig): string[] {
	const { sourceKeys } = requireAppRuntime(appConfig);
	return (loadProductionServerModules(appConfig)?.views ?? []).map((view) => sourceKeys.resolve(view));
}

/**
 * Absolute paths of the `.html` files the production server modules hold: every HTML file production can load.
 *
 * @throws When there is no map, so a build never takes a missing one for an app without HTML files, or when it names a
 * file of a package this process has not compiled, whose folder only the build that wrote the map knows.
 */
export function getServerModuleHtmlFiles(appConfig: EcoPagesAppConfig): string[] {
	const { sourceKeys } = requireAppRuntime(appConfig);
	return Object.keys(requireProductionServerModules(appConfig).modules)
		.filter((key) => key.endsWith('.html'))
		.map((key) => {
			const file = sourceKeys.locate(key);
			if (file !== undefined) return file;
			throw new Error(
				`The server-modules map names ${key}, a file of a package this process has not compiled. The browser build takes the map of its own build: run \`ecopages build\` again.`,
			);
		});
}

/** Components reachable from `app.ts` or Endpoints, by absolute path and export name. */
export function getServerGraphPartials(appConfig: EcoPagesAppConfig): Map<string, string[]> {
	const { sourceKeys } = requireAppRuntime(appConfig);
	return new Map(
		Object.entries(loadProductionServerModules(appConfig)?.partials ?? {}).map(([file, names]) => [
			sourceKeys.resolve(file),
			names,
		]),
	);
}

/**
 * Loads the production server-modules map or throws if `ecopages build` has not written it, or another version of
 * Ecopages did.
 */
export function requireProductionServerModules(appConfig: EcoPagesAppConfig): ProductionServerModulesManifest {
	const manifest = loadProductionServerModules(appConfig);
	if (manifest) return manifest;
	const { serverOutdir } = getServerBundleOutputPaths(appConfig);
	const payload = readServerModulesPayload(serverOutdir);
	if (payload?.version === SERVER_MODULES_MANIFEST_VERSION) {
		throw new Error(
			`${path.relative(appConfig.rootDir, getServerModulesManifestPath(serverOutdir))} is invalid: format ${SERVER_MODULES_MANIFEST_VERSION} records each emitted template by name, with its path and source key. Run \`ecopages build\` again.`,
		);
	}
	if (payload) {
		throw new Error(
			`${path.relative(appConfig.rootDir, getServerModulesManifestPath(serverOutdir))} was written by another version of Ecopages (format ${payload.version ?? 1}; this version reads format ${SERVER_MODULES_MANIFEST_VERSION}). Run \`ecopages build\` again.`,
		);
	}
	throw new Error('No production server-modules map. Run `ecopages build`.');
}

/**
 * The production server build holds no module for a source the app imports.
 *
 * @remarks
 * Production never compiles the source instead: the message names the source key and asks for `ecopages build`.
 */
export class MissingProductionServerModuleError extends Error {
	readonly sourceKey: string;

	constructor(sourceKey: string) {
		super(`No compiled server module for ${sourceKey}. Run \`ecopages build\`.`);
		this.name = 'MissingProductionServerModuleError';
		this.sourceKey = sourceKey;
	}
}

export function missingProductionServerModuleError(sourceKey: string): MissingProductionServerModuleError {
	return new MissingProductionServerModuleError(sourceKey);
}

function modulePathWithoutQuery(filePath: string): string {
	const query = filePath.indexOf('?');
	return query === -1 ? filePath : filePath.slice(0, query);
}

/**
 * The production map key of the module `filePath`, a module path that may carry a query: its source key.
 *
 * @remarks
 * Emitted modules name their sources by source key, relative to the app root inside it and by package outside it,
 * so a deploy moved or copied to any folder depth computes the same keys.
 */
export function productionModuleKey(keys: SourceKeys, filePath: string): string | undefined {
	return keys.find(modulePathWithoutQuery(filePath));
}

/**
 * True when `ecopages build` recorded a compiled module for `filePath`.
 */
export function hasProductionServerModule(appConfig: EcoPagesAppConfig, filePath: string): boolean {
	if (!appConfig.appRuntime) {
		return false;
	}
	const manifest = loadProductionServerModules(appConfig);
	if (!manifest) {
		return false;
	}
	const sourceKey = productionModuleKey(requireAppRuntime(appConfig).sourceKeys, filePath);
	return sourceKey !== undefined && sourceKey in manifest.modules;
}

/**
 * Whether the template at `filePath` exists for rendering.
 *
 * @remarks
 * At a sealed start only the server graph decides, with no read of the source tree: the template exists when the
 * build emitted a module for it. Elsewhere the source file counts too.
 */
export function hasServerTemplate(appConfig: EcoPagesAppConfig, filePath: string): boolean {
	return (
		(!appConfig.appRuntime?.processedAssets.isSealed && fileSystem.exists(filePath)) ||
		hasProductionServerModule(appConfig, filePath)
	);
}
