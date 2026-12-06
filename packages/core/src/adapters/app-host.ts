import type { DevSession, DevSessionOptions } from './node/dev-session.ts';
import type { PromptFunction } from './shared/runtime/port-manager.ts';
import type { ServerStaticBuilder, ServerStaticBuilderParams } from './shared/runtime/server-static-builder.ts';

/** The static export of `ecopages build` and `ecopages preview`. */
export interface BuildHost {
	createStaticBuilder(params: Omit<ServerStaticBuilderParams, 'staticSiteGenerator'>): ServerStaticBuilder;
}

/** The watch-mode session of `ecopages dev`, and how its child restarts. */
export interface DevHost {
	createSession(options: DevSessionOptions): DevSession;
	/** Exits with the code the CLI supervisor relaunches the dev child for. */
	exitForRestart(): never;
	/** The reason the CLI supervisor relaunched this child for, read once. */
	takeRestartReason(): string | undefined;
}

/**
 * What an app can do beyond serving, which the `ecopages` CLI hands it: build and dev code reach a running app only
 * through it, never by import.
 *
 * @remarks
 * The CLI preload registers it with the app it prepared (`registerPreparedServerGraphApp`), and a source-mode
 * `createApp()` passes the build host. A production start has none, so it loads no build or dev code.
 */
export interface AppHost {
	build?: BuildHost;
	dev?: DevHost;
	/** Asks whether to bind the next free port when the requested one is taken; without it, the bind fails. */
	promptForPort?: PromptFunction;
}
