/**
 * The emitted server graph this copy of core belongs to.
 *
 * @remarks
 * Core running from source reads `undefined`. The server graph build replaces this module's source with the graph's
 * own values (`createServerGraphPlugins`), so every graph, and every app a host process loads, reads its own
 * directory without consulting async context or process state.
 */
export type EmittedServerGraph = {
	/** Absolute directory of the emitted graph, with a trailing separator. */
	serverDir: string;
	/** Id shared with the other manifests of the same build. */
	buildId?: string;
	/** The source config the graph was built from, relative to `serverDir`. */
	sourceConfig?: string;
};

export const emittedServerGraph = undefined as EmittedServerGraph | undefined;
