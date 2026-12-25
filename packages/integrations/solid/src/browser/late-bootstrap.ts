/**
 * Hydrates each Solid root with a trigger when it fires, and loads Solid only then.
 *
 * @remarks
 * A production build puts the modules this package shares in one chunk, and that chunk imports Solid. So this module
 * imports none of them before a trigger fires: it repeats the names below, which their types check.
 *
 * @module
 */
import { startLateIslands } from '@ecopages/core/client';
import type * as elements from '../root/root-element.ts';
import type * as constants from '../solid.constants.ts';

const SCRIPT_ID: typeof constants.LATE_BOOTSTRAP_SCRIPT_ID = 'ecopages-solid-late-bootstrap';
const LATE_MODULE: typeof elements.LATE_ROOT_MODULE_ATTRIBUTE = 'data-eco-late-root-module';
const TRIGGER: typeof elements.LATE_ROOT_TRIGGER_ATTRIBUTE = 'data-eco-late-root-trigger';
const MODULE: typeof elements.ROOT_MODULE_ATTRIBUTE = 'data-eco-root-module';

startLateIslands({
	scriptId: SCRIPT_ID,
	lateModuleAttribute: LATE_MODULE,
	triggerAttribute: TRIGGER,
	moduleAttribute: MODULE,
	loadHydration: async () => (await import('./bootstrap.ts')).hydrateRoot,
});
