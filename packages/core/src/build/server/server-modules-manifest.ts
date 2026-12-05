import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { findSourceKey, resolveSourceKey } from '../../utils/source-key.ts';
import { getServerBundleOutputPaths } from '../server-bundle-deploy-manifest.ts';
import { SERVER_BUNDLE_DIR } from '../../utils/resolve-entry-file.ts';

export const SERVER_MODULES_MANIFEST_FILENAME = 'server-modules.json';

/**
 * Maps each server entry's source key (`toSourceKey`) to its emitted module, relative to
 * {@link ProductionServerModulesManifest.outdir}.
 */
export type ProductionServerModulesManifest = {
	outdir: string;
	buildId?: string;
	modules: Record<string, string>;
	/** Source keys of the views the server entry imported, which `ctx.render` may prepare (see `createServerGraphPlugins`). */
	views?: string[];
};

/**
 * The format of `server-modules.json`. Version 2 keys sources by `toSourceKey`, a source outside the root by its
 * package; the earlier unversioned file keyed it by a path climbing out of the root.
 */
const SERVER_MODULES_MANIFEST_VERSION = 2;

type ServerModulesManifestFile = {
	version: typeof SERVER_MODULES_MANIFEST_VERSION;
	buildId?: string;
	modules: Record<string, string>;
	views?: string[];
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
	};
	fileSystem.write(getServerModulesManifestPath(manifest.outdir), `${JSON.stringify(payload, null, '\t')}\n`);
}

/**
 * Source keys from `dist/server/server-modules.json`, before the app runtime exists.
 */
export function listProductionServerModuleKeysFromDist(rootDir: string, distDir: string): string[] | undefined {
	const payload = readProductionServerModulesFile(
		path.join(path.resolve(rootDir, distDir), SERVER_BUNDLE_DIR),
		rootDir,
	);
	return payload ? Object.keys(payload.modules) : undefined;
}

/**
 * @throws When an earlier version of Ecopages wrote the file, whose keys this version would not find.
 */
function readProductionServerModulesFile(outdir: string, rootDir: string): ServerModulesManifestFile | undefined {
	const manifestPath = getServerModulesManifestPath(outdir);
	if (!fileSystem.exists(manifestPath)) {
		return undefined;
	}

	let payload: Partial<ServerModulesManifestFile> | null;
	try {
		payload = JSON.parse(
			fileSystem.readFileSync(manifestPath).toString(),
		) as Partial<ServerModulesManifestFile> | null;
	} catch {
		return undefined;
	}
	if (!payload?.modules || typeof payload.modules !== 'object') {
		return undefined;
	}
	if (payload.version !== SERVER_MODULES_MANIFEST_VERSION) {
		throw new Error(
			`${path.relative(rootDir, manifestPath)} was written by an earlier version of Ecopages. Run \`ecopages build\` again.`,
		);
	}
	return payload as ServerModulesManifestFile;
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
	const payload = readProductionServerModulesFile(serverOutdir, appConfig.rootDir);
	if (!payload) {
		return undefined;
	}

	const manifest: ProductionServerModulesManifest = {
		outdir: serverOutdir,
		buildId: payload.buildId,
		modules: payload.modules,
		views: payload.views,
	};
	runtime.productionServerModules = manifest;
	return manifest;
}

/** Absolute paths of the views the server entry imported, from the emitted server graph. */
export function getServerGraphViewPaths(appConfig: EcoPagesAppConfig): string[] {
	return (loadProductionServerModules(appConfig)?.views ?? []).map((view) =>
		resolveSourceKey(appConfig.rootDir, view),
	);
}

/**
 * Loads the production server-modules map or throws if `ecopages build` has not written it.
 */
export function requireProductionServerModules(appConfig: EcoPagesAppConfig): ProductionServerModulesManifest {
	const manifest = loadProductionServerModules(appConfig);
	if (!manifest) {
		throw new Error('No production server-modules map. Run `ecopages build`.');
	}
	return manifest;
}

/**
 * Error when production cannot resolve a compiled server module.
 *
 * @remarks
 * Names the source file and tells the operator to run `ecopages build`. It is
 * never a compile fallback.
 */
/** The production server build holds no module for a source the app imports. */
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
 * Finds the production map key for `filePath`: its source key (`toSourceKey`), when the map records it.
 *
 * @remarks
 * Emitted modules name their sources by source key, relative to the app root inside it and by package outside it,
 * so a deploy moved or copied to any folder depth computes the same keys.
 */
export function matchProductionModuleKey(
	rootDir: string,
	filePath: string,
	modules: Record<string, string>,
): string | undefined {
	const sourceKey = findSourceKey(rootDir, modulePathWithoutQuery(filePath));
	return sourceKey !== undefined && sourceKey in modules ? sourceKey : undefined;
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
	return matchProductionModuleKey(appConfig.rootDir, filePath, manifest.modules) !== undefined;
}
