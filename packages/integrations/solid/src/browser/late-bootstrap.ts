/**
 * Hydrates each Solid root with a trigger when it fires, and loads Solid only then.
 *
 * @remarks
 * A production build puts the modules this package shares in one chunk, and that chunk imports Solid. So this module
 * imports none of them before a trigger fires: it repeats the names below, which their types check.
 *
 * @module
 */
import { startLateIslands } from '@ecopages/core/internal/client';
import type * as elements from '../root/root-element.ts';
import type * as constants from '../solid.constants.ts';
import type { Recorder } from '../solid-internals/waiting-events.ts';

const ROOT: typeof elements.ROOT_TAG = 'eco-solid-root';
const SCRIPT_ID: typeof constants.LATE_BOOTSTRAP_SCRIPT_ID = 'ecopages-solid-late-bootstrap';
const LATE_MODULE: typeof elements.LATE_ROOT_MODULE_ATTRIBUTE = 'data-eco-late-root-module';
const TRIGGER: typeof elements.LATE_ROOT_TRIGGER_ATTRIBUTE = 'data-eco-late-root-trigger';
const MODULE: typeof elements.ROOT_MODULE_ATTRIBUTE = 'data-eco-root-module';
const USED: typeof elements.USED_ROOT_ATTRIBUTE = 'data-eco-used-root';
const FAILED_LOAD: typeof elements.FAILED_LOAD_ATTRIBUTE = 'data-eco-failed-load';

/**
 * Whether the visitor used `host`, and not a root inside it, before its trigger was bound. Solid's hydration script
 * recorded that.
 */
function wasUsed(host: HTMLElement): boolean {
	const { events } = (globalThis as { _$HY?: Recorder })._$HY ?? {};
	return host.hasAttribute(USED) || (events?.some(([element]) => element.closest(ROOT) === host) ?? false);
}

startLateIslands({
	scriptId: SCRIPT_ID,
	lateModuleAttribute: LATE_MODULE,
	triggerAttribute: TRIGGER,
	moduleAttribute: MODULE,
	wasUsed,
	onLoadFailed: (host) => host.setAttribute(FAILED_LOAD, `${performance.now()}`),
	loadHydration: async () => (await import('./bootstrap.ts')).hydrateRoot,
});
