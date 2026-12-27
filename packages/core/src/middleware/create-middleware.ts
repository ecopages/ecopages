import type { MiddlewareHandler } from '../adapters/shared/http/run-middleware-chain.ts';
import { localsBrand } from '../types/locals-brand.ts';
import type {
	AnyEcoMiddleware,
	EcoMiddleware,
	GuardNext,
	GuardResult,
	GuardStage,
	ListLocals,
	MergeLocals,
	MiddlewareLocalsAfter,
	MiddlewareStage,
	MiddlewareStageInput,
	PassedBy,
	ProvidedBy,
	RuntimeMiddlewareStage,
	StageResult,
} from '../types/middleware-types.ts';
import { GuardPass } from '../types/guard-pass.ts';

/**
 * Creates one middleware from a stage.
 *
 * @remarks
 * The stage continues with `next(locals)` and the locals it passes become typed `locals` for everything after
 * it, with no declaration: the type is read from the `next` calls in the body. Returning a bare `Response` or
 * throwing one stops the request. `next` resolves to the response of the later stages, so a stage can still
 * edit it after `await next()`.
 */
export function createMiddleware<TResult extends StageResult | Promise<StageResult>>(
	stage: MiddlewareStage<{}, TResult>,
): EcoMiddleware<ProvidedBy<Awaited<TResult>>> {
	return brand([stage]);
}

/** The stages {@link createGuard} made. A composition holds the same stages, so it carries the mark. */
const guardStages = new WeakSet<RuntimeMiddlewareStage>();

/**
 * Creates a middleware that decides who may go on.
 *
 * @remarks
 * It refuses by returning a `Response` or throwing an `HttpError`, and lets the request through by returning
 * `next(locals)`, whose locals are typed as those of {@link createMiddleware}. `next` starts nothing by itself, so
 * nothing behind the guard runs before the guard has decided. Await what it looks up: a promise is truthy, so a check
 * of one refuses nobody. A promise passed to `next`, or as a local, is an error; one deeper in a local is not found.
 * To change the response of the later stages, use `createMiddleware`.
 *
 * Only what `next` returned in the same call lets a request through, so a guard cannot keep it for the next request.
 *
 * A guard works in every `middleware` list. Code that must not be public by mistake, such as a server function, asks
 * for one, and a middleware that only provides a value, such as a session that may be `null`, does not count.
 *
 * A guard that builds on others takes them first. They run before it, and their locals are typed in `ctx.locals`. A list
 * that names the new guard has them too, so it does not name them again.
 *
 * @example
 * ```ts
 * export const requireEditor = createGuard(async (ctx, next) => {
 * 	const user = await readUser(ctx.request);
 * 	if (!user) throw HttpError.Unauthorized();
 * 	if (user.role !== 'editor') throw HttpError.Forbidden();
 * 	return next({ user });
 * });
 *
 * export const requireAdmin = createGuard([requireEditor], ({ locals }, next) => {
 * 	if (!locals.user.isAdmin) throw HttpError.Forbidden();
 * 	return next();
 * });
 * ```
 */
export function createGuard<TResult extends GuardResult | Promise<GuardResult>>(
	guard: GuardStage<TResult>,
): EcoMiddleware<PassedBy<Awaited<TResult>>>;
export function createGuard<
	const TBefore extends readonly AnyEcoMiddleware[],
	TResult extends GuardResult | Promise<GuardResult>,
>(
	before: TBefore,
	guard: GuardStage<TResult, ListLocals<TBefore>>,
): EcoMiddleware<MergeLocals<ListLocals<TBefore>, PassedBy<Awaited<TResult>>>>;
export function createGuard(
	...options: [GuardStage] | [before: readonly AnyEcoMiddleware[], guard: GuardStage<GuardResult, never>]
): AnyEcoMiddleware {
	const [before, guard] = options.length === 1 ? [[], options[0]] : [options[0], options[1] as GuardStage];
	if (typeof guard !== 'function') throw new TypeError('[ecopages] createGuard() needs the function that decides.');
	const stage: MiddlewareStage = async (context, next) => {
		const passes = new Set<unknown>();
		const pass: GuardNext = (locals: object = {}): GuardPass<any> => {
			assertAwaited(locals);
			const made = new GuardPass(locals);
			passes.add(made);
			return made;
		};
		const decision: unknown = await guard(context, pass);
		if (decision instanceof GuardPass && passes.has(decision)) return next(decision.locals);
		if (decision instanceof Response) return decision;
		throw new TypeError(`[ecopages] A guard returned ${describeDecision(decision)}`);
	};
	guardStages.add(stage);
	return brand([...assertNoDuplicateStages(collectStages(before), 'guard'), stage]);
}

/** Says what is wrong with a value that is neither a pass of this call nor a `Response`. */
function describeDecision(decision: unknown): string {
	if (decision instanceof GuardPass) {
		return 'the next() of another call. Its locals may belong to another request, so call next() each time the guard runs.';
	}
	if (decision instanceof Error) return `${decision.name} instead of throwing it.`;
	const value = decision === undefined ? 'nothing' : 'a value that decides nothing';
	return `${value}. Return next() to let the request through, or refuse it with a Response or an HttpError.`;
}

/**
 * Refuses what a guard forgot to await: a promise is always truthy, so the check of one let everyone through.
 *
 * @remarks
 * The promise is no longer awaited by anyone once this throws, so its own failure is marked as handled.
 *
 * @throws When the locals are a promise, or one of them is.
 */
function assertAwaited(locals: object): void {
	if (ignoreFailure(locals)) {
		throw new TypeError('[ecopages] A guard called next() with a promise. Await it before the guard checks it.');
	}
	const pending = Object.entries(locals).filter(([, value]) => ignoreFailure(value));
	if (pending.length > 0) {
		const names = pending.map(([name]) => `"${name}"`).join(', ');
		throw new TypeError(`[ecopages] A guard provided ${names} as a promise. Await it before the guard checks it.`);
	}
}

/** Marks the failure of a promise as handled. Returns whether the value is one. */
function ignoreFailure(value: unknown): boolean {
	const holdsProperties = (typeof value === 'object' && value !== null) || typeof value === 'function';
	if (!holdsProperties || !('then' in value) || typeof value.then !== 'function') return false;
	Promise.resolve(value).catch(() => undefined);
	return true;
}

/** Whether {@link createGuard} made a stage {@link flattenMiddleware} returned. */
export function isGuardStage(stage: RuntimeMiddlewareStage): boolean {
	return guardStages.has(stage);
}

/**
 * Composes middleware and inline stages into one middleware, in order.
 *
 * @remarks
 * Each stage is either a middleware or an inline function whose `ctx.locals` is typed from everything provided
 * by the stages before it, so a dependent stage needs no annotation. The result is itself a middleware: list
 * it in `middleware`, or use it as a stage of another composition. A later stage that provides the same key
 * wins, as it does at runtime. Overloads cover four stages; nest a composition to go further.
 */
export function composeMiddleware<A extends MiddlewareStageInput<{}>>(
	a: A,
): EcoMiddleware<MiddlewareLocalsAfter<{}, A>>;
export function composeMiddleware<
	A extends MiddlewareStageInput<{}>,
	B extends MiddlewareStageInput<MiddlewareLocalsAfter<{}, A>>,
>(a: A, b: B): EcoMiddleware<MiddlewareLocalsAfter<MiddlewareLocalsAfter<{}, A>, B>>;
export function composeMiddleware<
	A extends MiddlewareStageInput<{}>,
	B extends MiddlewareStageInput<MiddlewareLocalsAfter<{}, A>>,
	C extends MiddlewareStageInput<MiddlewareLocalsAfter<MiddlewareLocalsAfter<{}, A>, B>>,
>(a: A, b: B, c: C): EcoMiddleware<MiddlewareLocalsAfter<MiddlewareLocalsAfter<MiddlewareLocalsAfter<{}, A>, B>, C>>;
export function composeMiddleware<
	A extends MiddlewareStageInput<{}>,
	B extends MiddlewareStageInput<MiddlewareLocalsAfter<{}, A>>,
	C extends MiddlewareStageInput<MiddlewareLocalsAfter<MiddlewareLocalsAfter<{}, A>, B>>,
	D extends MiddlewareStageInput<MiddlewareLocalsAfter<MiddlewareLocalsAfter<MiddlewareLocalsAfter<{}, A>, B>, C>>,
>(
	a: A,
	b: B,
	c: C,
	d: D,
): EcoMiddleware<
	MiddlewareLocalsAfter<MiddlewareLocalsAfter<MiddlewareLocalsAfter<MiddlewareLocalsAfter<{}, A>, B>, C>, D>
>;
export function composeMiddleware(...stages: readonly (AnyEcoMiddleware | RuntimeMiddlewareStage)[]): AnyEcoMiddleware {
	return brand(assertNoDuplicateStages(collectStages(stages), 'composition'));
}

/**
 * The key of the stages each made middleware holds.
 *
 * @remarks
 * The stages are a non-enumerable property, so a copy such as `{ ...auth }` carries the brand but no stages and is
 * rejected when listed, instead of proving locals it never provides.
 */
const stagesKey = Symbol('ecopages.middlewareStages');

function brand<TLocals extends object>(stages: readonly RuntimeMiddlewareStage[]): EcoMiddleware<TLocals> {
	const made: EcoMiddleware<TLocals> = { [localsBrand]: (locals: TLocals) => locals };
	Object.defineProperty(made, stagesKey, { value: stages });
	return made;
}

function stagesOf(entry: AnyEcoMiddleware): readonly RuntimeMiddlewareStage[] | undefined {
	return Object.getOwnPropertyDescriptor(entry, stagesKey)?.value;
}

/**
 * Says that everyone may use what lists it. It checks nothing.
 *
 * @remarks
 * Use it where a missing guard is reported: on a server function, and on a route beside a guarded wildcard. A search
 * for it then finds the ones that are public on purpose. A guard that lets everyone through would count as protection.
 */
export const anyone = createMiddleware((_context, next) => next());

const [anyoneStage] = collectStages([anyone]);

/** Whether a stage {@link flattenMiddleware} returned is the one of {@link anyone}. */
export function isAnyoneStage(stage: RuntimeMiddlewareStage): boolean {
	return stage === anyoneStage;
}

/**
 * Flattens a middleware list into the ordered functions a request pipeline runs.
 *
 * @remarks
 * A plain `(ctx, next)` function is one stage. A middleware made by `createMiddleware`, `createGuard` or
 * `composeMiddleware` contributes its stages, in order. Every declared stage runs, so the same stage reached twice is rejected: it
 * would run twice, and the locals the types promise after it would no longer match what a stage in between left
 * behind. Declare a shared guard once, in the composition that owns it. A stage is typed for the context it reads,
 * so the pipeline that runs it names that context as `TContext`; this is the one place the two are joined.
 *
 * @throws When one stage appears twice, naming both positions and `label`, or when an entry is an object no
 * factory made.
 */
export function flattenMiddleware<TContext extends { readonly locals: object }>(
	entries: readonly (AnyEcoMiddleware | RuntimeMiddlewareStage)[] | undefined,
	label = 'middleware list',
): MiddlewareHandler<TContext>[] {
	return assertNoDuplicateStages(collectStages(entries ?? []), label) as MiddlewareHandler<TContext>[];
}

function collectStages(entries: readonly (AnyEcoMiddleware | RuntimeMiddlewareStage)[]): RuntimeMiddlewareStage[] {
	return entries.flatMap((entry) => {
		if (typeof entry === 'function') {
			return [entry];
		}
		const stages = stagesOf(entry);
		if (!stages) {
			throw new Error(
				'[ecopages] A middleware list holds an object that createMiddleware, createGuard or composeMiddleware did not make. List the middleware itself, not a copy of it.',
			);
		}
		return [...stages];
	});
}

function assertNoDuplicateStages(stages: RuntimeMiddlewareStage[], label: string): RuntimeMiddlewareStage[] {
	const firstSeen = new Map<RuntimeMiddlewareStage, number>();
	stages.forEach((stage, index) => {
		const first = firstSeen.get(stage);
		if (first !== undefined) {
			throw new Error(
				`[ecopages] The ${label} runs the same middleware stage twice, at positions ${first} and ${index}. Declare a shared guard once, in the composition that owns it.`,
			);
		}
		firstSeen.set(stage, index);
	});
	return stages;
}
