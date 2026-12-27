import { fileSystem } from '@ecopages/file-system';
import MagicString from 'magic-string';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { defaultResolveConditions, userResolveConditions } from '../rolldown/resolve-conditions.ts';
import { composeSourceMaps } from '../source-maps.ts';
import { copyStandalonePackages } from './copy-standalone-packages.ts';
import { planStandalonePackages, standalonePathOf } from './plan-standalone-packages.ts';
import type { StandaloneManifest } from '../../deployment/standalone-manifest.ts';

/**
 * Makes the server graph in `serverDir` standalone: copies every package it imports into its `node_modules`
 * ({@link planStandalonePackages}, {@link copyStandalonePackages}) and points each of its imports there. Returns what
 * the deploy manifest records, or `undefined` when the config opts out (`build.standalone: false`).
 *
 * @remarks
 * Runs last in the build, just before the deploy manifest. Until then the graph imports packages from where they are
 * installed, which the build itself runs it from: core is a package the graph shares, so a copy in the graph's
 * `node_modules` would be a second core in this process. An import of a package the app does not declare names the
 * installed file by a path that leaves the graph's folder (`createInstalledPackageExternalPlugin`); here it becomes
 * the bare specifier the module wrote, which resolves in the copied `node_modules`, or the path of the copied file when
 * the module named the file itself. The location of an installed file the graph compiled becomes the path of its copy.
 * The scan covers Node's and Bun's
 * conditions, Bun's both with and without `module-sync` since the copy may run on a Bun before 1.5.0, plus the
 * `--conditions` the build ran with, which the copied export maps are pinned to.
 */
export async function writeStandaloneServer(
	appConfig: EcoPagesAppConfig,
	serverDir: string,
): Promise<StandaloneManifest | undefined> {
	const { standalone } = appConfig.build;
	if (standalone === false) return undefined;
	const imports = [...requireAppRuntime(appConfig).serverGraphPackageImports.values()];
	const appImporter = path.join(appConfig.rootDir, 'package.json');
	const pinnedConditions = userResolveConditions();
	const flags = pinnedConditions.map((condition) => `--conditions=${condition}`);
	const plan = await planStandalonePackages({
		roots: imports.map(({ specifier, importer }) => ({ specifier, importer: importer ?? appImporter })),
		include: standalone.include,
		rootDir: appConfig.rootDir,
		conditionSets: [
			defaultResolveConditions('node', flags),
			defaultResolveConditions('bun', flags),
			defaultResolveConditions('bun', flags, false),
		],
	});
	const copied = await copyStandalonePackages(plan.placements, serverDir, {
		pinnedConditions,
		whole: new Set(standalone.include),
	});
	const renames = new Map<string, string>();
	for (const { specifier, emittedAs } of imports) {
		if (path.isAbsolute(specifier)) {
			renames.set(emittedAs, renames.get(emittedAs) ?? standalonePathOf(specifier, plan.placements));
		} else if (emittedAs !== specifier) renames.set(emittedAs, specifier);
	}
	if (renames.size > 0) renameEmittedImports(serverDir, renames);
	return copied;
}

/**
 * Replaces each emitted import of a key of `renames`, as a string literal, by its value, in the graph's modules.
 *
 * @remarks
 * The rename changes the length of the lines it touches, so a module's linked `.map` is composed with a map of the
 * rename, and its positions still trace back to the source.
 */
function renameEmittedImports(serverDir: string, renames: ReadonlyMap<string, string>): void {
	const literals = new Map<string, string>();
	for (const [emitted, specifier] of renames) {
		for (const quote of ['"', "'"]) literals.set(`${quote}${emitted}${quote}`, `${quote}${specifier}${quote}`);
	}
	const walk = (dir: string) => {
		for (const entry of fileSystem.readdir(dir)) {
			const file = path.join(dir, entry.name);
			if (entry.name === 'node_modules') continue;
			if (fileSystem.isDirectory(file)) {
				walk(file);
				continue;
			}
			if (!/\.[cm]?js$/u.test(entry.name)) continue;
			const code = fileSystem.readFileSync(file);
			const renamed = new MagicString(code);
			for (const [literal, replacement] of literals) {
				for (let index = code.indexOf(literal); index >= 0; index = code.indexOf(literal, index + 1)) {
					renamed.overwrite(index, index + literal.length, replacement);
				}
			}
			if (!renamed.hasChanged()) continue;
			fileSystem.write(file, renamed.toString());
			const mapFile = `${file}.map`;
			if (!fileSystem.exists(mapFile)) continue;
			const map = composeSourceMaps(
				renamed.generateMap({ file: entry.name, source: entry.name, hires: 'boundary' }).toString(),
				fileSystem.readFileSync(mapFile),
			);
			fileSystem.write(mapFile, JSON.stringify(map));
		}
	};
	walk(serverDir);
}
