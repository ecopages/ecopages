import type { EcopagesWebSocketHandler } from '../../../types/contracts.ts';
import {
	compareSegmentPatterns,
	compileSegmentPattern,
	matchParsedSegmentPath,
	parseSegmentPath,
	type SegmentPattern,
} from '../../../router/server/segment-path-matcher.ts';

export type WebSocketRouteMatch = {
	handler: EcopagesWebSocketHandler<unknown, Record<string, string>>;
	params: Record<string, string>;
	kind: string;
};

/**
 * WebSocket handlers with their patterns parsed, from the most to the least specific one.
 *
 * @remarks Build it with {@link compileWebSocketRoutes} once the handlers are known, so an upgrade only
 * compares path segments.
 */
export type CompiledWebSocketRoutes = ReadonlyArray<{
	pattern: string;
	compiled: SegmentPattern<'websocket'>;
	handler: EcopagesWebSocketHandler<unknown, Record<string, string>>;
}>;

/** Parses and orders `handlers` as HTTP routes are ordered; patterns of the same shape keep their registration order. */
export function compileWebSocketRoutes(
	handlers: ReadonlyMap<string, EcopagesWebSocketHandler<unknown, Record<string, string>>>,
): CompiledWebSocketRoutes {
	return [...handlers]
		.map(([pattern, handler]) => ({ pattern, compiled: compileSegmentPattern(pattern, 'websocket'), handler }))
		.sort((left, right) => compareSegmentPatterns(left.compiled, right.compiled));
}

export function findWebSocketRoute(routes: CompiledWebSocketRoutes, pathname: string): WebSocketRouteMatch | null {
	const pathSegments = parseSegmentPath(pathname);
	for (const { pattern, compiled, handler } of routes) {
		const params = matchParsedSegmentPath(compiled, pathSegments);
		if (params !== null) return { handler, params, kind: pattern };
	}
	return null;
}
