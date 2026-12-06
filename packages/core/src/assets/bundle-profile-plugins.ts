import type { EcoBuildPlugin } from '../build/contracts/build-types.ts';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { BundleProfile } from './asset-processing-service/assets.types.ts';

/**
 * The build plugins of every distinct profile, each from the Integration that owns it, without repeats.
 *
 * @remarks
 * Plugins are deduplicated by identity: an Integration that returns one shared instance for several profiles has it
 * run once per build.
 *
 * @throws When a profile names an Integration the app does not register, or one that does not know the profile.
 */
export function getBundleProfilePlugins(
	appConfig: EcoPagesAppConfig,
	profiles: Iterable<BundleProfile | undefined>,
): EcoBuildPlugin[] {
	const plugins = new Set<EcoBuildPlugin>();
	const seen = new Set<string>();
	for (const profile of profiles) {
		if (!profile) continue;
		const key = JSON.stringify(profile);
		if (seen.has(key)) continue;
		seen.add(key);
		const integration = appConfig.integrations.find(({ name }) => name === profile.integration);
		if (!integration) {
			throw new Error(
				`[ecopages] A script names the bundle profile "${profile.id}" of Integration "${profile.integration}", which the app does not register.`,
			);
		}
		for (const plugin of integration.bundleProfiles(profile)) plugins.add(plugin);
	}
	return [...plugins];
}
