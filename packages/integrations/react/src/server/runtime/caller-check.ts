import { createMiddleware, type ApiHandlerContext, type MiddlewareList } from '@ecopages/core';
import { flattenMiddleware, isGuardStage } from '@ecopages/core/integration';
import { explainMissingGuard } from './missing-guard.ts';

/** Marks a server function or refresh as public, so a review can search for every one. It runs nothing. */
export const anyone = createMiddleware((_context, next) => next());

const [anyoneStage] = flattenMiddleware([anyone]);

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
	const isPublic = stages.some((stage) => stage === anyoneStage);
	const guards = (middleware ?? []).flatMap((entry, position) =>
		flattenMiddleware([entry]).some(isGuardStage) ? [position] : [],
	);
	if (isPublic && guards.length > 0) {
		throw new TypeError(
			`${label} lists anyone beside a guard. Remove anyone when the guard decides, or the guard when all may call it.`,
		);
	}
	if (!isPublic && guards.length === 0) throw new TypeError(`${label}: ${explainMissingGuard(name)}`);
	return { stages: stages.filter((stage) => stage !== anyoneStage), callers: isPublic ? 'anyone' : guards };
}
