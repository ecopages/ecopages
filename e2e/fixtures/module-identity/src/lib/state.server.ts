import type { HttpError } from '@ecopages/core/errors';
import { classId, countEvaluations, recordEvaluation } from './instrumentation.server';

/**
 * Stateful helper that `app.ts`, a Dynamic Page and two Endpoints import.
 *
 * @remarks
 * Each consumer reports the store's id, minted when this module evaluated, the id of its own import of core's
 * `HttpError` class, and how often this module evaluated: one instance of each gives one id of each and one
 * evaluation. The suite compares them across responses.
 */
recordEvaluation('state.server');

export class Store {
	readonly id = crypto.randomUUID();
	counter = 0;
}

export const store = new Store();

/** Describes the state a consumer sees; `consumerHttpError` is that consumer's own import of core's `HttpError`. */
export function describeState(consumer: string, consumerHttpError: typeof HttpError) {
	return {
		consumer,
		evaluations: countEvaluations('state.server'),
		storeId: store.id,
		counter: store.counter,
		httpErrorId: classId(consumerHttpError),
	};
}
