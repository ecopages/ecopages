/** The platform a native package was built for, as the build machine reported it. */
export type StandalonePlatform = {
	platform: string;
	arch: string;
	/** `glibc` or `musl`, on Linux only. */
	libc?: string;
};

/** A package a standalone build copied into `<distDir>/server/node_modules/`. */
export type StandalonePackageRecord = {
	name: string;
	version: string;
	/** Its folder below `node_modules`, such as `react` or `a/node_modules/b`. */
	path: string;
	/** Present for a package that holds a native addon, which runs only on this platform. */
	native?: StandalonePlatform;
};

/** What the deploy manifest records of a standalone build. */
export type StandaloneManifest = {
	packages: StandalonePackageRecord[];
	/** The source key of each file the copy compiled, by the key of the file it wrote. */
	keys: Record<string, string>;
};

/** The platform this process runs on, described as {@link StandalonePlatform}. */
export function currentPlatform(): StandalonePlatform {
	if (process.platform !== 'linux') return { platform: process.platform, arch: process.arch };
	const header = (process.report?.getReport() as { header?: { glibcVersionRuntime?: string } } | undefined)?.header;
	return { platform: process.platform, arch: process.arch, libc: header?.glibcVersionRuntime ? 'glibc' : 'musl' };
}

function describePlatform({ platform, arch, libc }: StandalonePlatform): string {
	return [platform, arch, libc].filter(Boolean).join('-');
}

/**
 * @throws When a native package of the standalone build was built for another platform than `running`, naming the
 * package and both platforms.
 *
 * @remarks
 * `running` defaults to {@link currentPlatform}, read only once a package holds a native addon, since it reads a
 * process report on Linux.
 */
export function assertStandalonePlatform(
	standalone: StandaloneManifest | undefined,
	describeDist: string,
	running?: StandalonePlatform,
): void {
	let current = running;
	for (const pkg of standalone?.packages ?? []) {
		if (!pkg.native) continue;
		current ??= currentPlatform();
		const { platform, arch, libc } = pkg.native;
		if (platform === current.platform && arch === current.arch && (libc ?? '') === (current.libc ?? '')) continue;
		throw new Error(
			`${describeDist} was built on ${describePlatform(pkg.native)} and cannot run on ${describePlatform(current)}: ${pkg.name}@${pkg.version} holds a native addon for ${describePlatform(pkg.native)}. Build on the platform that runs the server, such as in its container image.`,
		);
	}
}

/** Whether `value` has the shape of {@link StandaloneManifest}. */
export function isStandaloneManifest(value: unknown): value is StandaloneManifest {
	if (value === null || typeof value !== 'object') return false;
	const { packages, keys } = value as Partial<StandaloneManifest>;
	return (
		Array.isArray(packages) &&
		packages.every(
			(pkg) =>
				typeof pkg?.name === 'string' &&
				typeof pkg.version === 'string' &&
				typeof pkg.path === 'string' &&
				(pkg.native === undefined ||
					(typeof pkg.native.platform === 'string' && typeof pkg.native.arch === 'string')),
		) &&
		keys !== null &&
		typeof keys === 'object' &&
		Object.values(keys).every((key) => typeof key === 'string')
	);
}
