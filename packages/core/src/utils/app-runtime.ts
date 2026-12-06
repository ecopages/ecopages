import type { BuildRuntime } from '../config/assembly/build-runtime.ts';

export const MISSING_APP_RUNTIME = 'Missing app runtime. This config was never assembled.';

export const MISSING_BUILD_RUNTIME =
	'Missing build runtime. This app was finalized from a serve config, which builds nothing: run it through `ecopages build` or `ecopages dev`.';

/**
 * Returns the runtime attached during app config assembly.
 *
 * @throws When the config has no runtime, which means it skipped finalization.
 */
export function requireAppRuntime<TRuntime>(owner: { appRuntime?: TRuntime | null }): TRuntime {
	const runtime = owner.appRuntime;
	if (runtime === undefined || runtime === null) {
		throw new Error(MISSING_APP_RUNTIME);
	}

	return runtime;
}

/**
 * Returns the build state `ecopages build` and `ecopages dev` attach to the app runtime.
 *
 * @throws When the config has no runtime, or one finalized from a serve config, which has no build state.
 */
export function requireBuildRuntime(owner: { appRuntime?: { build: BuildRuntime | null } | null }): BuildRuntime {
	const build = requireAppRuntime(owner).build;
	if (!build) {
		throw new Error(MISSING_BUILD_RUNTIME);
	}

	return build;
}
