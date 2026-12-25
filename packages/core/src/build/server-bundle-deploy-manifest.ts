import { assertStandalonePlatform, type StandaloneManifest } from '../deployment/standalone-manifest.ts';
import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { CLIENT_OUTPUT_DIR, SERVER_BUNDLE_DIR, SERVER_BUNDLE_FILENAME } from '../utils/resolve-entry-file.ts';
import { ensureProductionBuildId } from './production-build-id.ts';
import { SERVE_CONFIG_FILENAME } from '../deployment/serve-config.ts';
import {
	ProductionBundle,
	SERVER_BUNDLE_MANIFEST_FILENAME,
	type ServerBundleDeployManifest,
} from '../deployment/production-bundle.ts';

/** The `package.json` beside the deploy manifest, which makes `.js` chunks load as ES modules. */
export const SERVER_BUNDLE_PACKAGE_FILENAME = 'package.json';
const DEFAULT_DIST_DIR = 'dist';

/**
 * The output directories of one app's production build.
 *
 * @remarks
 * `serverOutdir` is the server graph the app runs from when it runs from one (`AppRuntime.serverGraph`), so a
 * build writes its route list, ledger and server files beside the graph it renders from. Otherwise it is
 * `<distDir>/server`.
 */
export function getServerBundleOutputPaths(appConfig: EcoPagesAppConfig): {
	distDir: string;
	serverOutdir: string;
	serverEntryPath: string;
	manifestPath: string;
} {
	const distDir = path.resolve(appConfig.rootDir, appConfig.distDir);
	const serverOutdir = appConfig.appRuntime?.serverGraph?.dir ?? path.join(distDir, SERVER_BUNDLE_DIR);
	const serverEntryPath = path.join(serverOutdir, SERVER_BUNDLE_FILENAME);
	const manifestPath = path.join(serverOutdir, SERVER_BUNDLE_MANIFEST_FILENAME);

	return { distDir, serverOutdir, serverEntryPath, manifestPath };
}

/**
 * Writes the deploy manifest beside the server entry, after the `package.json` that makes its chunks ESM, so the
 * manifest is the last file a build writes.
 *
 * The manifest names the serve config `eco.serve.mjs` beside the entry, which every server graph build emits.
 *
 * @param options.outputDir - Directory that receives the manifest instead of `<distDir>/server`.
 * @param options.sourceConfigAliases - The paths that named the source config only by its real path
 * (`BuildRuntime.acceptedConfigSpellings`).
 */
export function writeServerBundleDeployManifest(
	appConfig: EcoPagesAppConfig,
	serverEntryPath: string,
	options?: { outputDir?: string; standalone?: StandaloneManifest; sourceConfigAliases?: Iterable<string> },
): void {
	const manifestDir = options?.outputDir ?? getServerBundleOutputPaths(appConfig).serverOutdir;
	const payload: ServerBundleDeployManifest = {
		serverEntry: path.relative(manifestDir, serverEntryPath),
		serveConfig: SERVE_CONFIG_FILENAME,
		buildId: ensureProductionBuildId(appConfig),
		standalone: options?.standalone,
	};
	const aliases = [...(options?.sourceConfigAliases ?? [])].sort();
	if (aliases.length > 0) payload.sourceConfigAliases = aliases;
	fileSystem.ensureDir(manifestDir);
	fileSystem.write(
		path.join(manifestDir, SERVER_BUNDLE_PACKAGE_FILENAME),
		`${JSON.stringify({ type: 'module' }, null, '\t')}\n`,
	);
	fileSystem.write(
		path.join(manifestDir, SERVER_BUNDLE_MANIFEST_FILENAME),
		`${JSON.stringify(payload, null, '\t')}\n`,
	);
}

/**
 * Selects the build output directory whose server bundle `ecopages start` runs.
 *
 * @remarks
 * `ecopages start` does not load the app config, so it cannot read `distDir` from it. A given `distDir` is used
 * as is. Otherwise the directories directly below `cwd` that hold `server/manifest.json` are the candidates:
 * one is used, none or several fail. Dot-prefixed directories count; symlinked and nested outputs (`out/web`) do
 * not, and need `--dist-dir`. Guessing between several would run a stale bundle from an earlier build
 * that used another `distDir`.
 *
 * An app where nothing needs a server builds no server bundle; `build.output` in the user config lists what needs
 * one. When the selected output, or `dist` when none is named, holds built HTML but no bundle, the error says so and
 * points to `ecopages preview` instead of asking for another build. A static-only build in a custom `distDir` needs
 * `--dist-dir` to be recognised.
 *
 * @param options.cwd - Project root.
 * @param options.distDir - Directory named with `--dist-dir`, relative to `cwd`.
 * @returns The absolute path of the build output directory.
 */
export async function resolveProductionDistDir(options: { cwd?: string; distDir?: string } = {}): Promise<string> {
	const cwd = path.resolve(options.cwd ?? path.cwd());
	const describe = (distDir: string) => path.relative(cwd, distDir) || '.';

	const staticOnlyError = (distDir: string) =>
		new Error(
			`${describe(distDir)}/ holds a static-only build: it has no server bundle, so \`ecopages start\` cannot run it. Serve it with \`ecopages preview\` or deploy ${describe(distDir)}/${CLIENT_OUTPUT_DIR}/ to a static host.`,
		);
	const holdsBuiltHtml = (distDir: string) => fileSystem.exists(path.join(distDir, CLIENT_OUTPUT_DIR, 'index.html'));

	if (options.distDir !== undefined) {
		const distDir = path.resolve(cwd, options.distDir);
		if (!fileSystem.exists(new ProductionBundle(distDir, cwd).manifestPath)) {
			throw holdsBuiltHtml(distDir)
				? staticOnlyError(distDir)
				: new Error(
						`No production bundle found in ${describe(distDir)}/${SERVER_BUNDLE_DIR}. Run \`ecopages build\` first.`,
					);
		}
		return distDir;
	}

	const manifests = await fileSystem.glob([`{*,.*}/${SERVER_BUNDLE_DIR}/${SERVER_BUNDLE_MANIFEST_FILENAME}`], {
		cwd,
	});
	const distDirs = manifests
		.map((manifest) => path.resolve(cwd, manifest, '..', '..'))
		.filter((distDir) => resolveProductionServerEntry(cwd, distDir) !== undefined)
		.sort();
	if (distDirs.length > 1) {
		throw new Error(
			`Multiple production bundles found: ${distDirs.map(describe).join(', ')}. Pass --dist-dir <dir> to select one.`,
		);
	}
	if (distDirs.length === 0) {
		const defaultDistDir = path.join(cwd, DEFAULT_DIST_DIR);
		if (holdsBuiltHtml(defaultDistDir)) {
			throw staticOnlyError(defaultDistDir);
		}
		throw new Error(
			'No production bundle found. Run `ecopages build` before starting in production mode, or pass --dist-dir <dir> for an output that is not a direct subdirectory.',
		);
	}
	return distDirs[0]!;
}

/**
 * Returns the server entry that `ecopages start` runs, or `undefined` when the build output has no manifest or its entry is missing.
 *
 * @param rootDir - Project root; `distDir` is relative to it.
 * @param distDir - The build output directory.
 * @throws When the entry the manifest names lies outside the build output or links out of it ({@link ProductionBundle}).
 */
export function resolveProductionServerEntry(rootDir: string, distDir: string): string | undefined {
	return new ProductionBundle(distDir, rootDir).serverEntry();
}

/**
 * Checks, before a start spawns anything, that the native packages a standalone build copied were built for this
 * platform; `ecopages start` checks here, before the runtime loads a package that loads its addon as it is imported.
 *
 * @throws When the bundle in `distDir` has no readable manifest, or a native package targets another platform.
 */
export function assertProductionPlatform(rootDir: string, distDir: string): void {
	const bundle = new ProductionBundle(distDir, rootDir);
	assertStandalonePlatform(bundle.requireManifest().standalone, bundle.describe(bundle.dir));
}
