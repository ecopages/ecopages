import type { EcoPagesAppConfig } from '../config/internal-types.ts';

export function getDevToolbarPackageSpec(appConfig: Pick<EcoPagesAppConfig, 'devToolbar'>): string | undefined {
	const spec = appConfig.devToolbar?.package?.trim();
	return spec || undefined;
}

/** The toolbar's package export resolves from the app, like an import made by one of its Browser Scripts. */
export function resolveConfiguredDevToolbarClient(
	appConfig: EcoPagesAppConfig,
): { specifier: string; resolveFrom: string } | undefined {
	const specifier = getDevToolbarPackageSpec(appConfig);
	return specifier ? { specifier, resolveFrom: appConfig.absolutePaths.projectDir } : undefined;
}
