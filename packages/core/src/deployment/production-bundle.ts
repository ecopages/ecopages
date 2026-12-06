import { path } from '@ecopages/file-system/path';
import { fileSystem, type FileStats } from '@ecopages/file-system';
import { isPathInside, isPathStrictlyInside } from '../utils/path-containment.ts';
import { SERVER_BUNDLE_DIR } from '../utils/resolve-entry-file.ts';
import { isStandaloneManifest, type StandaloneManifest } from './standalone-manifest.ts';

export const SERVER_BUNDLE_MANIFEST_FILENAME = 'manifest.json';

/**
 * Describes the server bundle in `<distDir>/server/manifest.json`.
 *
 * @remarks
 * Every path is relative to the manifest directory, so the bundle runs from wherever it lies. `buildId` is shared
 * with the other production manifests so `ecopages start` can refuse a mixed `dist/`.
 */
export interface ServerBundleDeployManifest {
	serverEntry: string;
	/** The serve config a start loads instead of the app's config, `eco.serve.mjs`. */
	serveConfig?: string;
	/** Id shared with `routes.json`, `server-modules.json`, and `processed-assets.json`. */
	buildId?: string;
	/** Present for a standalone build: the packages copied into `node_modules` beside the server entry. */
	standalone?: StandaloneManifest;
	/**
	 * Paths, relative to the manifest directory, that named the source config only by its real path in the build, which
	 * a start accepts as written (`namesGraphConfig`).
	 */
	sourceConfigAliases?: string[];
}

/** A file a manifest lists, which the bundle requires inside itself and on disk. */
export type ListedFile = { file: string; label: string; listedBy: string };

/** The links a path in the bundle may pass through, past which it is taken for a loop. */
const MAX_LINKS = 40;

function lstatOrUndefined(file: string): FileStats | undefined {
	try {
		return fileSystem.lstat(file);
	} catch {
		return undefined;
	}
}

function isServerBundleDeployManifest(value: unknown): value is ServerBundleDeployManifest {
	if (typeof value !== 'object' || value === null) return false;
	const { serverEntry, standalone, sourceConfigAliases } = value as Partial<ServerBundleDeployManifest>;
	return (
		typeof serverEntry === 'string' &&
		(standalone === undefined || isStandaloneManifest(standalone)) &&
		(sourceConfigAliases === undefined ||
			(Array.isArray(sourceConfigAliases) && sourceConfigAliases.every((alias) => typeof alias === 'string')))
	);
}

/**
 * One build output directory, the `distDir` a start selects, and every file it executes or imports from it.
 *
 * @remarks
 * The `ecopages start` launcher, the graph's config loader and the completeness check all resolve through this one
 * class, so the entry the launcher spawns, the serve config the graph imports and every listed server module and
 * output are checked against the selected bundle before anything runs them. `dist/` is trusted executable code: the
 * check gives a clear error for a broken layout, not a security boundary.
 *
 * A listed file must lie in the bundle by its path ({@link requireListed}), and a file of the bundle is followed
 * through links only while they stay in the bundle's real folder, so a link to a sibling file is reported without
 * touching what it links to. A link target is followed one segment at a time, from the real folder holding the link or,
 * for an absolute target, from the root of the file system, as the system resolves it: a `..` after a linked folder
 * climbs from where that link leads. The walk enters only the bundle's real folder and the folders on the way to it
 * or to the bundle as named, so it never touches a file outside the bundle; reaching the bundle as named continues
 * from its real folder, however the system spells that path. The bundle's own folder may be a link, as
 * `dist -> releases/v1` is.
 */
export class ProductionBundle {
	/** The bundle as named, absolute. */
	readonly dir: string;
	/** The bundle's `server/` folder, as named. */
	readonly serverDir: string;
	/** The folder messages name files from. */
	private readonly describeFrom: string;
	private realDir: string | undefined;

	/**
	 * @param dir - The build output directory, absolute or relative to `describeFrom`.
	 * @param describeFrom - The folder messages name files from, such as the working directory of the launcher.
	 */
	constructor(dir: string, describeFrom: string = path.cwd()) {
		this.describeFrom = path.resolve(describeFrom);
		this.dir = path.resolve(this.describeFrom, dir);
		this.serverDir = path.join(this.dir, SERVER_BUNDLE_DIR);
	}

	/** The deploy manifest's path, as named. */
	get manifestPath(): string {
		return path.join(this.serverDir, SERVER_BUNDLE_MANIFEST_FILENAME);
	}

	/** `file` relative to the folder messages name files from. */
	describe(file: string): string {
		return path.relative(this.describeFrom, file) || '.';
	}

	/**
	 * The deploy manifest, or `undefined` when the bundle holds none or it cannot be read.
	 *
	 * @throws When the manifest is a link out of the bundle.
	 */
	readManifest(): ServerBundleDeployManifest | undefined {
		const resolved = this.resolve(this.manifestPath, 'bundle manifest');
		if (resolved === undefined) return undefined;
		try {
			const manifest: unknown = JSON.parse(fileSystem.readFileSync(resolved));
			return isServerBundleDeployManifest(manifest) ? manifest : undefined;
		} catch {
			return undefined;
		}
	}

	/**
	 * The deploy manifest.
	 *
	 * @throws When the bundle holds no readable manifest.
	 */
	requireManifest(): ServerBundleDeployManifest {
		const manifest = this.readManifest();
		if (!manifest) {
			throw new Error(
				`No readable production bundle manifest in ${this.describe(this.manifestPath)}. Run \`ecopages build\` again.`,
			);
		}
		return manifest;
	}

	/**
	 * The server entry the manifest names, as named in the bundle, or `undefined` when the bundle has no manifest or
	 * the entry is missing.
	 *
	 * @throws When the entry lies outside the bundle or links out of it.
	 */
	serverEntry(): string | undefined {
		const manifest = this.readManifest();
		if (!manifest) return undefined;
		const entry: ListedFile = {
			file: path.join(this.serverDir, manifest.serverEntry),
			label: 'server entry',
			listedBy: this.manifestPath,
		};
		this.requireListed(entry);
		return this.resolve(entry.file, entry.label) === undefined ? undefined : entry.file;
	}

	/**
	 * The serve config the manifest names, as named in the bundle, before any check of the file.
	 *
	 * @throws When the bundle holds no readable manifest, or the manifest names no serve config, as one an older
	 * `@ecopages/core` wrote.
	 */
	listedServeConfig(): ListedFile {
		const manifest = this.requireManifest();
		if (!manifest.serveConfig) {
			throw new Error(
				`${this.describe(this.manifestPath)} names no serve config, so an older @ecopages/core built it. Run \`ecopages build\` again.`,
			);
		}
		return {
			file: path.join(this.serverDir, manifest.serveConfig),
			label: 'serve config',
			listedBy: this.manifestPath,
		};
	}

	/**
	 * The serve config the manifest names, as named in the bundle.
	 *
	 * @throws As {@link listedServeConfig} does, and when the config is missing, outside the bundle or links out of it.
	 */
	serveConfig(): string {
		const config = this.listedServeConfig();
		this.requireListed(config);
		this.require(config.file, config.label);
		return config.file;
	}

	/** Fails for a listed file that is not in the bundle, by its path alone. */
	requireListed({ file, listedBy }: ListedFile): void {
		if (!isPathStrictlyInside(file, this.dir)) {
			throw new Error(
				`${this.describe(listedBy)} lists ${this.describe(file)}, which is outside ${this.describe(this.dir)}. Run \`ecopages build\` again.`,
			);
		}
	}

	/** The real path of `file`, a path in the bundle, or `undefined` when it does not exist. */
	resolve(file: string, label: string): string | undefined {
		const realDir = this.real();
		if (realDir === undefined) return undefined;
		const outside = new Error(
			`The production ${label} ${this.describe(file)} links outside ${this.describe(this.dir)}. Run \`ecopages build\` again.`,
		);
		const onTheWay = (candidate: string) =>
			isPathInside(candidate, realDir) || [realDir, this.dir].some((dir) => isPathInside(dir, candidate));
		const pending = path.relative(this.dir, file).split('/').filter(Boolean);
		let resolved = realDir;
		for (let links = 0; pending.length > 0;) {
			const segment = pending.shift()!;
			if (segment === '..') {
				resolved = path.dirname(resolved);
				continue;
			}
			const next = path.join(resolved, segment);
			if (next === this.dir) {
				resolved = realDir;
				continue;
			}
			if (!onTheWay(next)) throw outside;
			const stats = lstatOrUndefined(next);
			if (!stats) return undefined;
			if (!stats.isSymbolicLink) {
				resolved = next;
				continue;
			}
			if (++links > MAX_LINKS) throw outside;
			const target = fileSystem.readlink(next);
			const root = path.isAbsolute(target) ? path.parse(target).root : '';
			if (root !== '') resolved = root;
			pending.unshift(
				...target
					.slice(root.length)
					.split('/')
					.filter((part) => part !== '' && part !== '.'),
			);
		}
		if (!isPathInside(resolved, realDir)) throw outside;
		return resolved;
	}

	/** Fails for a file of the bundle that does not exist. */
	require(file: string, label: string): string {
		const resolved = this.resolve(file, label);
		if (resolved === undefined) {
			throw new Error(`The production ${label} ${this.describe(file)} is missing. Run \`ecopages build\` again.`);
		}
		return resolved;
	}

	private real(): string | undefined {
		if (this.realDir === undefined && fileSystem.exists(this.dir)) this.realDir = fileSystem.realpath(this.dir);
		return this.realDir;
	}
}
