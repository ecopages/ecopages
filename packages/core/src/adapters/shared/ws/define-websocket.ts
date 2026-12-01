import type { WebSocketDefinition } from '../../../types/contracts.ts';

/**
 * Defines a WebSocket route outside `app.ts`, typed as `app.websocket()` types an inline handler.
 *
 * @remarks
 * `params` is typed from the `:name` segments of `path`, and `socket.context` from what `context()` returns.
 * Register the result with `app.websocket(definition)`. `context()` must come before the other hooks: inference
 * runs in the order they are written, and a hook ahead of it fixes the context as `undefined`.
 */
export function defineWebSocket<const TPath extends string, TContext = undefined>(
	definition: WebSocketDefinition<TPath, TContext>,
): WebSocketDefinition<TPath, TContext> {
	return definition;
}
