import { type LateIslandsOptions, startLateIslands } from '@ecopages/core/client';
import {
	LATE_ROOT_MODULE_ATTRIBUTE,
	LATE_ROOT_TRIGGER_ATTRIBUTE,
	ROOT_MODULE_ATTRIBUTE,
} from '../root/root-element.ts';
import { LATE_BOOTSTRAP_SCRIPT_ID } from '../solid.constants.ts';

/**
 * Hydrates each Solid root with a trigger when it fires.
 *
 * @remarks
 * `loadHydration` imports the bootstrap, so nothing here may import Solid, or a module that does.
 */
export function startLateRoots(loadHydration: LateIslandsOptions['loadHydration']): void {
	startLateIslands({
		scriptId: LATE_BOOTSTRAP_SCRIPT_ID,
		lateModuleAttribute: LATE_ROOT_MODULE_ATTRIBUTE,
		triggerAttribute: LATE_ROOT_TRIGGER_ATTRIBUTE,
		moduleAttribute: ROOT_MODULE_ATTRIBUTE,
		loadHydration,
	});
}
