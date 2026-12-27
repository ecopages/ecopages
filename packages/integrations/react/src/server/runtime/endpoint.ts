import { HttpError } from '@ecopages/core/errors';
import {
	SchemaError,
	validateStandardSchema,
	type ApiHandler,
	type ApiHandlerContext,
	type RequestValidationIssue,
} from '@ecopages/core';
import { readSchemaBody, refuseCrossSiteRequest, runMiddlewareChain } from '@ecopages/core/internal/server';
import { describeTarget } from './describe-target.ts';
import { SERVER_FUNCTION_PATH } from './endpoint-path.ts';
import type { ServerFunctionsOptions } from './function-limits.ts';
import { findUnsendable } from './sendable-props.ts';
import type { ServerFunctionDefinition } from './server-function.ts';

const DEFAULT_MAX_BODY_SIZE = 100 * 1024;
const DEFAULT_TIMEOUT_MS = 30_000;

export type ServerFunctionRouteOptions = ServerFunctionsOptions & {
	appMaxBodySize: number;
	/** Finds a function by the id a caller sent. */
	find: (id: string) => Promise<ServerFunctionDefinition | undefined>;
};

const refuse = (status: number, error: string, extra: Record<string, unknown> = {}): Response =>
	Response.json(
		{ error, ...extra },
		{ status, headers: { 'Cache-Control': 'no-store', ...(status === 413 ? { Connection: 'close' } : {}) } },
	);

/**
 * The one route that answers every call to a server function.
 *
 * @remarks
 * Only a `POST` reaches it: another method on the address is answered like any other request of the app. Then, in
 * order: a caller of this site, a known id, a JSON request, which a browser never sends to another origin unasked, a declared body size, the function's middleware with its guard, the body, the schema, the `check` of a refresh and the handler. One
 * time limit covers all of it, so a call always ends, and no step starts after that: a write must not follow a `504`.
 * Nothing a caller sent is read before the guard allows it. An error a handler throws goes to the app's own error
 * handling: `app.onError` answers it when set. Otherwise the status, message and `details` of an `HttpError` reach the
 * browser, so write a message the caller may read, and any other error answers a plain 500 and is logged.
 */
export function createServerFunctionRoute(options: ServerFunctionRouteOptions): ApiHandler {
	const maxBodySize = Math.min(options.maxBodySize ?? DEFAULT_MAX_BODY_SIZE, options.appMaxBodySize);
	const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
	return {
		path: `${SERVER_FUNCTION_PATH}/:id`,
		method: 'POST',
		crossSite: false,
		handler: async (context) => {
			const refusal = refuseCrossSiteRequest(context.request, { trustedOrigins: options.allowedOrigins });
			if (refusal) return refusal;
			const lifetime = startLifetime(context.request.signal, timeoutMs);
			let streams = false;
			const respond: Respond = async ({ flight, identity }, value) => {
				if (lifetime.hasExpired()) throw new Error('The caller already has its answer.');
				const response = await flight?.respond(value, lifetime, identity);
				streams = response !== undefined;
				return response;
			};
			try {
				return await lifetime.race(async () => {
					const definition = await options.find(String(context.params.id));
					if (!definition) return refuse(404, 'Unknown server function');
					if (!isJson(context.request)) return refuse(415, 'Unsupported Media Type');
					if (Number(context.request.headers.get('content-length')) > maxBodySize) {
						return refuse(413, 'Payload Too Large');
					}
					const stages = definition.stages.map(
						(stage): typeof stage =>
							(stageContext, next) =>
								lifetime.signal.aborted ? refuseEnded() : stage(stageContext, next),
					);
					const response = await runMiddlewareChain(stages, context, () =>
						call(definition, context, maxBodySize, lifetime.signal, respond),
					);
					return explainRedirect(response, context.request);
				});
			} finally {
				if (!streams) lifetime.end();
			}
		},
	};
}

const isJson = (request: Request): boolean =>
	/^application\/json\s*(?:;|$)/i.test(request.headers.get('content-type') ?? '');

/** The answer of a call that ended before its handler ran. Its caller left or has the `504`, so nobody reads it. */
const refuseEnded = (): Response => refuse(499, 'The call has ended');

/**
 * Turns a redirect of middleware, such as a guard that sends visitors to a sign-in page, into an error with its target.
 *
 * @remarks
 * `fetch` would follow it and give the caller a page in place of a value, or fail with no reason on another origin. The
 * query stays out, since it can hold a token.
 */
function explainRedirect(response: Response, request: Request): Response {
	const location = response.headers.get('Location');
	if (response.status < 300 || response.status > 399 || location === null) return response;
	const headers = new Headers(response.headers);
	for (const name of ['Location', 'Content-Length', 'Content-Type']) headers.delete(name);
	headers.set('Cache-Control', 'no-store');
	const error = `The server redirected the call to ${describeTarget(location, request.url)}`;
	return Response.json({ error }, { status: 403, headers });
}

/** Streams the value of a function with Flight output, or gives `undefined` for one that answers with data. */
type Respond = (definition: ServerFunctionDefinition, value: unknown) => Promise<Response | undefined>;

async function call(
	definition: ServerFunctionDefinition,
	context: ApiHandlerContext,
	maxBodySize: number,
	signal: AbortSignal,
	respond: Respond,
): Promise<Response> {
	const { request, locals } = context;
	if (signal.aborted) return refuseEnded();
	let input: unknown;
	if (definition.input) {
		const body = await readSchemaBody(request, maxBodySize);
		if ('status' in body) return refuse(body.status, body.error);
		try {
			input = await validateStandardSchema(definition.input, body.value);
		} catch (error) {
			if (error instanceof SchemaError) return refuse(400, 'Invalid input', { issues: readIssues(error) });
			throw error;
		}
	}

	if (signal.aborted) return refuseEnded();
	if (definition.check) {
		const { name, file } = definition.identity;
		if ((await definition.check({ locals, input, signal })) !== undefined) {
			throw new TypeError(
				`The check of ${name} (${file}) returned a value. It refuses by throwing an HttpError, and returns nothing.`,
			);
		}
		if (signal.aborted) return refuseEnded();
	}
	const value = await definition.handler({
		request: definition.input ? request : limitBody(request, maxBodySize),
		locals,
		input,
		signal,
	});
	const streamed = await respond(definition, value);
	if (streamed) return streamed;
	assertJsonResult(definition, value);
	return Response.json({ value }, { headers: { 'Cache-Control': 'no-store' } });
}

/**
 * The request with a body that fails with a `413` once more than `limit` bytes of it arrived.
 *
 * @remarks
 * For a function without an `input` schema, whose body only its handler reads: a body sent in chunks declares no
 * length. A body middleware already read is left as it is.
 */
function limitBody(request: Request, limit: number): Request {
	if (!request.body || request.bodyUsed || request.body.locked) return request;
	let received = 0;
	const counter = new TransformStream<Uint8Array, Uint8Array>({
		transform(chunk, controller) {
			received += chunk.byteLength;
			if (received > limit) throw new HttpError(413, 'Payload Too Large');
			controller.enqueue(chunk);
		},
	});
	return new Request(request, { body: request.body.pipeThrough(counter), duplex: 'half' } as RequestInit);
}

function readIssues({ issues }: SchemaError): RequestValidationIssue[] {
	return issues.map(({ message, path }) => ({
		message,
		path: path?.map((segment) => (typeof segment === 'object' ? segment.key : segment)) as
			(string | number)[] | undefined,
	}));
}

/** How long one call may work: until the caller leaves, the time limit passes, or its answer is sent. */
export type CallLifetime = {
	signal: AbortSignal;
	/** Whether nobody waits for the answer, so an error in it is not worth a log line. A passed time limit is. */
	hasLeft(): boolean;
	/** Aborts `signal` because nobody reads the rest of the answer. */
	leave(): void;
	/** Releases the timer and the listener. */
	end(): void;
};

/**
 * Starts the lifetime of a call.
 *
 * @remarks
 * The signal is a controller of this call, and its listener and timer go with {@link CallLifetime.end}, so nothing
 * outlives the request. `AbortSignal.any()` and `AbortSignal.timeout()` would leave that to the garbage collector.
 */
function startLifetime(
	caller: AbortSignal,
	timeoutMs: number,
): CallLifetime & { hasExpired(): boolean; race<T>(task: () => Promise<T>): Promise<T> } {
	const controller = new AbortController();
	const { signal } = controller;
	const follow = () => controller.abort(caller.reason);
	if (caller.aborted) follow();
	else caller.addEventListener('abort', follow, { once: true });
	let expire: (error: Error) => void = () => undefined;
	let expired = false;
	const timer = setTimeout(() => {
		const error = new HttpError(504, 'The server function took too long');
		expired = true;
		controller.abort(error);
		expire(error);
	}, timeoutMs);
	return {
		signal,
		hasLeft: () => caller.aborted,
		hasExpired: () => expired,
		leave: () => controller.abort(new Error('The caller left before the answer ended.')),
		race: (task) => Promise.race([task(), new Promise<never>((_resolve, reject) => (expire = reject))]),
		end() {
			clearTimeout(timer);
			caller.removeEventListener('abort', follow);
		},
	};
}

/**
 * Fails a result JSON would change without a word, such as a `Date`, a `Map` or a class instance.
 *
 * @remarks
 * A function whose code makes React elements answers with Flight instead, which keeps a `Date` and a `Map` and refuses a
 * class instance itself.
 */
function assertJsonResult({ identity }: ServerFunctionDefinition, value: unknown): void {
	const problem = findUnsendable(value, 'the result');
	if (!problem) return;
	const hint =
		problem.what === 'a React element'
			? ' The build did not find the code that makes it: reach it from the handler through static imports, not through a computed import() or a value set elsewhere.'
			: '';
	throw new TypeError(
		`${identity.name} (${identity.file}) returned a value the browser would not get as it is: ${problem.path} is ${problem.what}.${hint} Return strings, finite numbers, booleans, null, and plain objects or arrays of them.`,
	);
}
