/**
 * The dev side of core: what `ecopages dev` hands a running app through its {@link AppHost}.
 *
 * @remarks
 * Internal to the `ecopages` CLI. Serve code never imports this entry; it reaches the dev session, the Project
 * Watcher, HMR, the dev toolbar and the port prompt only through the host.
 */
import type { AppHost } from './adapters/app-host.ts';
import { DevSession } from './adapters/node/dev-session.ts';
import { createClackDefaultPrompt } from './adapters/shared/runtime/port-manager-default-prompt.ts';
import { ECOPAGES_DEV_RESTART_EXIT_CODE, ECOPAGES_DEV_RESTART_REASON_ENV } from './dev/development-restart.ts';
import { getEcopagesEnv } from './environment.ts';

/** The host of an `ecopages dev` child: its watch-mode session, its restart, and the port prompt. */
export function createDevHost(): AppHost {
	return {
		dev: {
			createSession: (options) => new DevSession(options),
			exitForRestart: () => process.exit(ECOPAGES_DEV_RESTART_EXIT_CODE),
			takeRestartReason: () => {
				const reason = getEcopagesEnv(ECOPAGES_DEV_RESTART_REASON_ENV);
				delete process.env[ECOPAGES_DEV_RESTART_REASON_ENV];
				return reason;
			},
		},
		promptForPort: createClackDefaultPrompt(),
	};
}
