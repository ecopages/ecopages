import type { HttpError } from '@ecopages/core/errors';

/**
 * Stateful helper that `app.ts`, a Dynamic Page and two Endpoints import.
 *
 * @remarks
 * The evaluation count, the published app store and the app's `HttpError` class live on `globalThis` only as test instrumentation: they are
 * how the suite sees a second evaluation of this module, which is the defect under test.
 */
type Instrumentation = { evaluations: number; appStore?: Store; appHttpError?: typeof HttpError };

const instrumentation = ((globalThis as { __ecoModuleIdentity?: Instrumentation }).__ecoModuleIdentity ??= {
	evaluations: 0,
});
instrumentation.evaluations += 1;

export class Store {
	readonly id = crypto.randomUUID();
	counter = 0;
}

export const store = new Store();

/**
 * Called by `app.ts` with its own `HttpError` import, so every other consumer can compare its own imports with the
 * app's.
 */
export function publishAppStore(appHttpError: typeof HttpError): void {
	instrumentation.appStore = store;
	instrumentation.appHttpError = appHttpError;
}

/** Describes the state a consumer sees; `consumerHttpError` is that consumer's own import of core's `HttpError`. */
export function describeState(consumer: string, consumerHttpError: typeof HttpError) {
	const appStore = instrumentation.appStore;
	return {
		consumer,
		evaluations: instrumentation.evaluations,
		storeId: store.id,
		counter: store.counter,
		sameStoreAsApp: appStore === store,
		appStoreIsStore: appStore instanceof Store,
		httpErrorSameAsApp: instrumentation.appHttpError === consumerHttpError,
	};
}
