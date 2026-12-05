import { IS_PRODUCTION_BUILD, reportHydrationDuration } from '@ecopages/core/client';

let hydrationStartedAt: number | undefined;

/**
 * Starts timing a Page hydration. A production build drops the clock.
 *
 * @remarks
 * The start time is module state of this Browser Runtime module, so a rerun of the Page bootstrap that evaluates
 * `page-hydration.ts` again still ends the time that an earlier evaluation started.
 */
export function startHydrationClock(): void {
	if (!IS_PRODUCTION_BUILD) hydrationStartedAt = performance.now();
}

/** Reports the time since {@link startHydrationClock} to the Browser Runtime, when a clock is running. */
export function recordHydrationTiming(): void {
	if (!IS_PRODUCTION_BUILD && hydrationStartedAt !== undefined) {
		reportHydrationDuration(Math.round(performance.now() - hydrationStartedAt));
	}
}
