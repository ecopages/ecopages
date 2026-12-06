export type RerunScriptCallback = () => void;

/** Attribute storing the original module `src` after cache-busting. */
export const RERUN_SRC_ATTR = 'data-eco-rerun-src';

const rerunScripts = new Map<string, RerunScriptCallback>();

/**
 * @remarks The returned function removes the callback only while it is still registered for this script id.
 */
export function registerRerunScript(scriptId: string, callback: RerunScriptCallback): () => void {
	rerunScripts.set(scriptId, callback);
	return () => {
		if (rerunScripts.get(scriptId) === callback) rerunScripts.delete(scriptId);
	};
}

export function getRegisteredRerunScript(scriptId: string | null): RerunScriptCallback | null {
	return scriptId === null ? null : (rerunScripts.get(scriptId) ?? null);
}
