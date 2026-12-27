import type { ApiHandlerContext, MiddlewareList } from '@ecopages/core';
import { flattenMiddleware, isAnyoneStage, isGuardStage } from '@ecopages/core/internal/server';
import { explainMissingGuard } from './missing-guard.ts';

/** Who may call a function: `anyone`, or the positions in its middleware list that hold a guard. */
export type Callers = 'anyone' | readonly number[];

export type CallerCheck = {
	stages: ReturnType<typeof flattenMiddleware<ApiHandlerContext>>;
	callers: Callers;
};

/**
 * Reads who may call a function from its middleware.
 *
 * @throws When the list holds neither a guard nor `anyone`, or both.
 */
export function readCallerCheck(name: string, label: string, middleware: MiddlewareList | undefined): CallerCheck {
	const stages = flattenMiddleware<ApiHandlerContext>(middleware, label);
	const isPublic = stages.some(isAnyoneStage);
	const guards = (middleware ?? []).flatMap((entry, position) =>
		flattenMiddleware([entry]).some(isGuardStage) ? [position] : [],
	);
	if (isPublic && guards.length > 0) {
		throw new TypeError(
			`${label} lists anyone beside a guard. Remove anyone when the guard decides, or the guard when all may call it.`,
		);
	}
	if (!isPublic && guards.length === 0) throw new TypeError(`${label}: ${explainMissingGuard(name)}`);
	return { stages: stages.filter((stage) => !isAnyoneStage(stage)), callers: isPublic ? 'anyone' : guards };
}
