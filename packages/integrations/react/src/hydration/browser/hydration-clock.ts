import { IS_PRODUCTION_BUILD } from '@ecopages/core/internal/client';
import { reportHydrationDuration } from '@ecopages/core/dev-client';

let hydrationStartedAt: number | undefined;

/**
 * Starts timing a Page hydration. A production build drops the clock.
 *
 * @remarks
 * The start time is module state of this Browser Runtime module, kept apart from `page-hydration.ts` so a
 * production build drops it with its readers. A rerun of the Page bootstrap calls the callback that
 * `page-hydration.ts` registered with `registerRerunScript`, which hydrates again and starts a new clock.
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
