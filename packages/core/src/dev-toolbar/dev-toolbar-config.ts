import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { isEcopagesEnvDisabled } from '../environment.ts';
import { getDevToolbarPackageSpec } from './dev-toolbar-package.ts';

export type DevToolbarConfig = {
	/**
	 * Whether the in-browser dev toolbar is enabled during development.
	 *
	 * @default true when `package` is configured
	 */
	enabled?: boolean;
	/**
	 * Client package entry resolved from the application project.
	 *
	 * @remarks
	 * Install the package in the app (for example `@ecopages/dev-toolbar`) and
	 * point `package` at its browser bootstrap export. Core builds that entry in the development vendor graph.
	 */
	package?: string;
};

/**
 * Returns whether the dev toolbar should be injected for the current process.
 */
export function isDevToolbarEnabled(
	appConfig: Pick<EcoPagesAppConfig, 'devToolbar'>,
	options: { watch: boolean },
): boolean {
	if (!options.watch) {
		return false;
	}

	if (isEcopagesEnvDisabled('ECOPAGES_DEV_TOOLBAR')) {
		return false;
	}

	if (!getDevToolbarPackageSpec(appConfig)) {
		return false;
	}

	return appConfig.devToolbar?.enabled !== false;
}
