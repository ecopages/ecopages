/**
 * Browser helpers the packages of this repository share with core. They are not public API and change without notice.
 */
export { IS_PRODUCTION_BUILD } from '../browser-env.ts';
export { adoptDocumentNonce, applyDocumentNonce } from '../client/document-nonce.ts';
export {
	hasEarlyEvents,
	recordEarlyEvents,
	type RecordedEvent,
	replayEarlyEvents,
	takeEarlyEvents,
} from '../client/early-events.ts';
export { registerIslandAdapter } from '../client/island-lifecycle.ts';
export { startLateIslands } from '../client/late-islands.ts';
export { GLOBAL_INJECTOR_MAP_TYPE } from '../types/partial.ts';
export { findLostInJson } from '../utils/lost-in-json.ts';
