import type {
	ApiHandlerContext,
	MiddlewareList,
	StandardSchema,
	StandardSchemaV1,
	WithMiddlewareLocals,
} from '@ecopages/core';
import type { ReactElement, ReactNode } from 'react';

/** What the build adds to each call, so the server and the browser name a part or function the same way. */
export type DeclaredIdentity = { id: string; name: string; file: string; takesChildren: boolean };

export type InputOf<TSchema> = TSchema extends StandardSchemaV1 ? StandardSchemaV1.InferInput<TSchema> : undefined;
export type ParsedInputOf<TSchema> = TSchema extends StandardSchemaV1
	? StandardSchemaV1.InferOutput<TSchema>
	: undefined;

type LocalsOf<TMiddleware extends MiddlewareList> = WithMiddlewareLocals<
	ApiHandlerContext<Request, unknown>,
	TMiddleware
>['locals'];

export type ServerFunctionContext<TSchema, TMiddleware extends MiddlewareList> = {
	request: Request;
	/** What the middleware provided. */
	locals: LocalsOf<TMiddleware>;
	/** The input as `input` parsed it, or `undefined` without a schema. */
	input: ParsedInputOf<TSchema>;
	/** Aborts when the caller leaves or the time limit passes. */
	signal: AbortSignal;
};

export type ServerFunctionOptions<
	TSchema extends StandardSchema | undefined,
	TMiddleware extends MiddlewareList,
	TResult,
> = {
	/** Checks and types the input. Without it the function takes none, and a body is never read. */
	input?: TSchema;
	/**
	 * Who may call the function: a guard made by `createGuard()`, or `anyone` for a public one.
	 *
	 * @remarks
	 * It runs before the body is read. A check on one record belongs in the handler, which has the input.
	 */
	middleware: TMiddleware;
	handler: (context: ServerFunctionContext<TSchema, TMiddleware>) => Promise<TResult> | TResult;
};

type Json = string | number | boolean | null | undefined | readonly Json[] | { readonly [key: string]: Json };

type NotSent<TReason extends string> = { readonly notSent: TReason };

/**
 * `T` when it arrives as it was sent, between a server function and its caller, and an error that says why in place of
 * each part JSON drops or changes.
 *
 * @remarks
 * React elements stay as they are, since a function whose code makes them answers with Flight. `any` and `unknown`
 * pass, and the sender checks the value again as it sends it. What fits {@link Json} passes as a whole, since a type
 * that names itself, such as that of a JSON column, has no end to walk to. An `Error` passes too: its type is that of any
 * object with a name and a message, and the server refuses a real one.
 */
type Sent<T> = unknown extends T
	? T
	: [T] extends [Json]
		? T
		: [ReactNode] extends [T]
			? T
			: T extends string | number | boolean | null | undefined | void | ReactElement
				? T
				: T extends bigint | symbol
					? NotSent<'JSON has no such value'>
					: T extends (...args: never) => unknown
						? NotSent<'A function stays on the server'>
						: T extends { toJSON(...args: never): unknown }
							? NotSent<'JSON changes it, send a string or a number'>
							: T extends NotPlain
								? NotSent<'JSON loses it, send a plain object or an array'>
								: { [K in keyof T]: Sent<T[K]> };

/**
 * Nothing for a result the caller gets as it is. For another, a `handler` that returns {@link Sent}, so the error of
 * the compiler names the property and the reason.
 */
export type SendsResult<TResult> = [TResult] extends [Sent<TResult>] ? unknown : { handler: () => Sent<TResult> };

type NotPlain =
	| ReadonlyMap<unknown, unknown>
	| ReadonlySet<unknown>
	| RegExp
	| Promise<unknown>
	| ArrayBuffer
	| ArrayBufferView
	| Response;

export type CallOptions = { signal?: AbortSignal };

/** The function a client component imports: calling it sends a request to the server. */
export type ServerFunction<TSchema extends StandardSchema | undefined, TResult> = TSchema extends StandardSchema
	? (input: Sent<InputOf<TSchema>>, options?: CallOptions) => Promise<TResult>
	: (input?: undefined, options?: CallOptions) => Promise<TResult>;

/** What a server component's `render` gets beside its input. */
export type PartContext = {
	/** Stands for what the Page passed as children. The elements stay with the Page. */
	children: ReactNode;
	/** Aborts when the visitor leaves, or when a refresh passes its time limit. Pass it to a slow data source. */
	signal: AbortSignal;
};

/** What `refresh.check` gets: the props the caller asks for, before anything renders. */
export type RefreshCheckContext<TSchema, TMiddleware extends MiddlewareList> = Omit<
	ServerFunctionContext<TSchema, TMiddleware>,
	'request'
>;

export type ServerComponentOptions<
	TSchema extends StandardSchema,
	TMiddleware extends MiddlewareList = MiddlewareList,
> = {
	/** Checks and types the props, on a Page render too, so defaults and transforms always apply. */
	input: TSchema;
	/**
	 * Lets a client component inside the part render it again with `useRefresh()`.
	 *
	 * @remarks
	 * It opens the part to calls from outside the page, so its `middleware` needs a guard or `anyone`, as that of a
	 * server function. The caller chooses the props, so whoever a guard lets in can ask for the part with any id. A
	 * refresh with a guard therefore needs `check`, which sees the parsed props and what the middleware provided, and
	 * refuses by throwing an `HttpError`. `'any-props'` says that all of them are harmless.
	 *
	 * Neither runs when a Page renders the part: the Page has its own middleware and chooses the props itself.
	 */
	refresh?: {
		middleware: TMiddleware;
		check?: 'any-props' | ((context: RefreshCheckContext<TSchema, TMiddleware>) => void | Promise<void>);
	};
	render: (input: ParsedInputOf<TSchema>, context: PartContext) => ReactNode | Promise<ReactNode>;
};
