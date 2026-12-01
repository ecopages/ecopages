/**
 * The emitted server graph an app runs from, as the graph records it about itself.
 *
 * @remarks
 * The graph build binds every `createApp` its modules import to the graph (`createServerGraphBindingPlugin`), so
 * each app reads its own graph from the module that created it, with no process state: a wrapper that imports
 * `app.mjs`, or two apps in one host process, need nothing from the launcher.
 */
export type ServerGraph = {
	/** Absolute directory of the emitted graph. */
	dir: string;
	/** Id the graph was emitted with, shared with the other manifests of the same build. */
	buildId?: string;
	/**
	 * Absolute path of the source config the graph was built from, or `undefined` when the graph emitted no config.
	 *
	 * @remarks
	 * The file itself need not exist in a deployment: it names the config a `createApp({ configFile })` must name.
	 */
	sourceConfig?: string;
};
