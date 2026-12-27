/**
 * The static bootstrap of React Island Hosts with a trigger.
 *
 * @remarks
 * Core links it as a package script on every Page that has such Islands. It imports neither React nor a component
 * before a trigger fires. A production build puts the modules this package shares in one chunk, and that chunk imports
 * React when an app has a foreign boundary. So this module imports none of them: it repeats the names below, which
 * their types check.
 *
 * @module
 */
import { hasEarlyEvents, recordEarlyEvents, startLateIslands, takeEarlyEvents } from '@ecopages/core/internal/client';
import type * as names from '../../bundling/bootstrap-package-paths.ts';

const SCRIPT_ID: typeof names.LATE_ISLAND_BOOTSTRAP_SCRIPT_ID = 'ecopages-react-late-island-bootstrap';
const LATE_MODULE: typeof names.LATE_ISLAND_MODULE_ATTRIBUTE = 'data-eco-late-island-module';
const LATE_TRIGGER: typeof names.LATE_ISLAND_TRIGGER_ATTRIBUTE = 'data-eco-late-island-trigger';
const ISLAND_MODULE: typeof names.ISLAND_MODULE_ATTRIBUTE = 'data-eco-island-module';

startLateIslands({
	scriptId: SCRIPT_ID,
	lateModuleAttribute: LATE_MODULE,
	triggerAttribute: LATE_TRIGGER,
	moduleAttribute: ISLAND_MODULE,
	wasUsed: hasEarlyEvents,
	recordWhileLoading: recordEarlyEvents,
	onLoadFailed: takeEarlyEvents,
	loadHydration: async () => (await import('./island-bootstrap.ts')).hydrateIslandHost,
});
