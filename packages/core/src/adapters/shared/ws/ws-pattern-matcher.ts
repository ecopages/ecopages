import type { EcopagesWebSocketHandler } from '../../../types/contracts.ts';
import {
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
 * WebSocket handlers with their patterns parsed, in registration order.
 *
 * @remarks Build it with {@link compileWebSocketRoutes} once the handlers are known, so an upgrade only
 * compares path segments.
 */
export type CompiledWebSocketRoutes = ReadonlyArray<{
	pattern: string;
	compiled: SegmentPattern<'websocket'>;
	score: number;
	handler: EcopagesWebSocketHandler<unknown, Record<string, string>>;
}>;

/**
 * The specificity of a WebSocket pattern, higher first.
 *
 * @remarks
 * It counts segments wherever they are, unlike `compareSegmentPatterns`, which orders HTTP routes from left to
 * right: `/:room/log/live` comes before `/admin/:id/:view`.
 */
function scoreWebSocketPattern({ segments }: SegmentPattern<'websocket'>): number {
	const literals = segments.filter((segment) => segment.kind === 'literal').length;
	const params = segments.length - literals;
	const suffixed = segments.filter((segment) => segment.kind === 'parameter' && segment.suffix).length;
	return literals * 100 - params * 10 + suffixed * 5 + segments.length;
}

export function compileWebSocketRoutes(
	handlers: ReadonlyMap<string, EcopagesWebSocketHandler<unknown, Record<string, string>>>,
): CompiledWebSocketRoutes {
	return [...handlers].map(([pattern, handler]) => {
		const compiled = compileSegmentPattern(pattern, 'websocket');
		return { pattern, compiled, score: scoreWebSocketPattern(compiled), handler };
	});
}

export function findWebSocketRoute(routes: CompiledWebSocketRoutes, pathname: string): WebSocketRouteMatch | null {
	const pathSegments = parseSegmentPath(pathname);
	let best: { score: number; match: WebSocketRouteMatch } | null = null;
	for (const { pattern, compiled, score, handler } of routes) {
		const params = matchParsedSegmentPath(compiled, pathSegments);
		if (params === null) continue;
		if (best === null || score > best.score) {
			best = { score, match: { handler, params, kind: pattern } };
		}
	}
	return best?.match ?? null;
}
