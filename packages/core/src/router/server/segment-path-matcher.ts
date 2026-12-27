import type { RouteRole } from './route-registry.ts';
import { HttpError } from '../../errors/http-error.ts';
import { normalizePathname } from '../../utils/path-pattern.ts';
import { hasKnownStaticExtension } from '../../utils/static-file-extensions.ts';
import type { PageParams } from '../../types/contracts.ts';

export type SegmentPathSyntax = 'filesystem' | 'api' | 'explicit' | 'websocket';
export type SegmentPathParams = PageParams;
export type ParsedSegmentPath = readonly string[];

type ParameterSegment = { name: string; suffix: string; rawSuffix: string };

type PatternSegment =
	| { kind: 'literal'; value: string }
	| ({ kind: 'parameter' } & ParameterSegment)
	| ({ kind: 'catch-all' } & ParameterSegment)
	| { kind: 'wildcard' };

/** Joined catch-all values make `explicit` and `websocket` params plain strings. */
type MatchedParams<S extends SegmentPathSyntax> = S extends 'explicit' | 'websocket'
	? Record<string, string>
	: SegmentPathParams;

type SegmentPathSyntaxOptions = {
	bracketParams: boolean;
	colonParams: boolean;
	bracketCatchAll: boolean;
	colonCatchAll: boolean;
	wildcard: boolean;
	catchAllValue: 'segments' | 'joined';
};

const syntaxOptions: Record<SegmentPathSyntax, SegmentPathSyntaxOptions> = {
	filesystem: {
		bracketParams: true,
		colonParams: false,
		bracketCatchAll: true,
		colonCatchAll: false,
		wildcard: false,
		catchAllValue: 'segments',
	},
	api: {
		bracketParams: true,
		colonParams: true,
		bracketCatchAll: true,
		colonCatchAll: false,
		wildcard: true,
		catchAllValue: 'segments',
	},
	explicit: {
		bracketParams: true,
		colonParams: true,
		bracketCatchAll: true,
		colonCatchAll: true,
		wildcard: false,
		catchAllValue: 'joined',
	},
	websocket: {
		bracketParams: false,
		colonParams: true,
		bracketCatchAll: false,
		colonCatchAll: false,
		wildcard: false,
		catchAllValue: 'joined',
	},
};

/**
 * The literal text after a parameter name, which cannot hold the characters that start another parameter.
 *
 * @throws When the suffix holds `:`, `[` or `]`, so a pattern like `/x/:name.:ext` fails when it is compiled
 * instead of matching nothing.
 */
function toParameterSuffix(segment: string, suffix: string): string {
	if (/[:[\]]/u.test(suffix)) {
		throw new Error(
			`Invalid route segment "${segment}": the text after a param name is a literal suffix and cannot hold ":", "[" or "]".`,
		);
	}
	return decodePatternLiteral(suffix);
}

/**
 * Reads `[name]` or `[name].suffix`: the name ends at the first `]`, and what follows must be empty or a literal
 * suffix that starts with a dot.
 */
function parseBracketParameter(segment: string, options: SegmentPathSyntaxOptions): PatternSegment | null {
	if (!segment.startsWith('[')) return null;
	const close = segment.indexOf(']');
	const catchAll = segment.startsWith('[...');
	if (catchAll ? !options.bracketCatchAll : !options.bracketParams) return null;
	const name = segment.slice(catchAll ? 4 : 1, close);
	if (close === -1 || !name) return null;
	const suffix = segment.slice(close + 1);
	if (suffix && !(suffix.startsWith('.') && suffix.length > 1)) return null;
	return {
		kind: catchAll ? 'catch-all' : 'parameter',
		name,
		suffix: toParameterSuffix(segment, suffix),
		rawSuffix: suffix,
	};
}

/**
 * Reads `:name` or `:name.suffix`: the name ends at the first dot, so a dot in a segment starts a literal suffix.
 */
function parseColonParameter(segment: string, options: SegmentPathSyntaxOptions): PatternSegment | null {
	if (!segment.startsWith(':')) return null;
	const catchAll = options.colonCatchAll && segment.startsWith(':...');
	const start = catchAll ? 4 : 1;
	const dot = segment.indexOf('.', start);
	const name = segment.slice(start, dot === -1 ? undefined : dot);
	if (!name || dot === segment.length - 1) return null;
	const rawSuffix = dot === -1 ? '' : segment.slice(dot);
	return {
		kind: catchAll ? 'catch-all' : 'parameter',
		name,
		suffix: toParameterSuffix(segment, rawSuffix),
		rawSuffix,
	};
}

function parseParameterSegment(segment: string, options: SegmentPathSyntaxOptions): PatternSegment | null {
	return (
		parseBracketParameter(segment, options) ?? (options.colonParams ? parseColonParameter(segment, options) : null)
	);
}

function parsePatternSegment(segment: string, options: SegmentPathSyntaxOptions): PatternSegment {
	if (options.wildcard && segment === '*') return { kind: 'wildcard' };

	const parameter = parseParameterSegment(segment, options);
	if (parameter) return parameter;

	return { kind: 'literal', value: decodePatternLiteral(segment) };
}

function decodePatternLiteral(segment: string): string {
	try {
		return decodeURIComponent(segment);
	} catch {
		return segment;
	}
}

function parsePattern(pattern: string, syntax: SegmentPathSyntax): PatternSegment[] {
	const options = syntaxOptions[syntax];
	const segments = normalizePathname(pattern)
		.split('/')
		.filter(Boolean)
		.map((segment) => parsePatternSegment(segment, options));
	if (segments.slice(0, -1).some((segment) => segment.kind === 'catch-all' && segment.suffix)) {
		throw new Error(`Invalid route "${pattern}": a suffixed catch-all must be the last segment.`);
	}
	return segments;
}

/**
 * A route pattern parsed once.
 *
 * @remarks
 * Build one with {@link compileSegmentPattern} when the route is registered, so a request only compares
 * path segments. {@link compareSegmentPatterns} orders it against other patterns.
 */
export type SegmentPattern<S extends SegmentPathSyntax = SegmentPathSyntax> = {
	readonly syntax: S;
	readonly segments: readonly PatternSegment[];
};

export function compileSegmentPattern<S extends SegmentPathSyntax>(pattern: string, syntax: S): SegmentPattern<S> {
	return { syntax, segments: parsePattern(pattern, syntax) };
}

/** How loosely one segment of a pattern constrains a path, from 0 for a literal; `undefined` is the pattern's end. */
function segmentLooseness(segment: PatternSegment | undefined): number {
	if (!segment) return 4;
	if (segment.kind === 'literal') return 0;
	if (segment.kind === 'parameter') return segment.suffix ? 1 : 2;
	return segment.kind === 'catch-all' && segment.suffix ? 3 : 5;
}

/**
 * Orders two patterns from the most to the least specific one, as `Array.prototype.sort` expects.
 *
 * @remarks
 * Segments are compared from left to right and the first difference decides, because an earlier literal
 * constrains a path more strongly than any number of later segments: `/admin/*` comes before
 * `/:org/:project/:issue`, so the middleware of an `/admin` group runs for `/admin/files/7`. A literal comes
 * before a param with a literal suffix, then a bare param, a suffixed catch-all and a bare catch-all or
 * wildcard. When one pattern ends where the other goes on, the longer one comes first, unless it goes on with a
 * bare catch-all or wildcard, which also matches no segments: `/docs` answers itself before `/docs/*`. Nothing
 * after a catch-all or wildcard counts.
 *
 * @returns 0 for patterns of the same shape, so a stable sort keeps their order.
 */
export function compareSegmentPatterns(left: SegmentPattern, right: SegmentPattern): number {
	const length = Math.max(left.segments.length, right.segments.length);
	for (let index = 0; index < length; index += 1) {
		const leftSegment = left.segments[index];
		const difference = segmentLooseness(leftSegment) - segmentLooseness(right.segments[index]);
		if (difference !== 0) return difference;
		if (leftSegment?.kind === 'catch-all' || leftSegment?.kind === 'wildcard') return 0;
	}
	return 0;
}

/**
 * Whether a route of `role` claims a file extension in its final segment, independently of any Params.
 *
 * @remarks
 * A suffix on a Param or catch-all, such as `[slug].html` or `[...path].md`, claims one for every route. A dot in a
 * literal final segment claims one only for an endpoint or a Generated File (`feed.xml.api.ts`, `llms.txt.file.ts`):
 * for a Page it is part of the name, so `docs/api.reference.tsx` is the Page `/docs/api.reference`, written as
 * `docs/api.reference/index.html`. An explicit `app.static` route has no file name to tell them apart, so the URL it
 * declares does: `/feed.xml` claims its extension and `/docs/api.reference` does not, because only a known static
 * extension (`hasKnownStaticExtension()`) names a file.
 */
export function hasLiteralRouteExtension(pattern: SegmentPattern, role: RouteRole | 'explicit'): boolean {
	const last = pattern.segments.at(-1);
	if (!last || last.kind === 'wildcard') return false;
	if (last.kind !== 'literal') return last.suffix !== '';
	if (role === 'explicit') return last.value.includes('.') && hasKnownStaticExtension(last.value);
	return role !== 'page' && LITERAL_EXTENSION.test(last.value);
}

const LITERAL_EXTENSION = /\.([a-z][\w+-]*)$/iu;

/**
 * The file extension the final segment of `pattern` ends with, without the dot, as every path the route matches ends
 * with it: `md` for `/docs/[...slug].md`, `txt` for `/llms.txt`, or `undefined` when the segment has none.
 */
export function readLiteralRouteExtension(pattern: SegmentPattern): string | undefined {
	const last = pattern.segments.at(-1);
	if (!last || last.kind === 'wildcard') return undefined;
	return LITERAL_EXTENSION.exec(last.kind === 'literal' ? last.value : last.suffix)?.[1];
}

/**
 * Normalizes and decodes a request pathname once for matching multiple routes.
 *
 * @remarks
 * Splits before percent-decoding, so an encoded slash remains within its
 * original segment. Malformed escapes throw an HTTP 400 {@link HttpError}.
 */
export function parseSegmentPath(pathname: string): ParsedSegmentPath {
	return normalizePathname(pathname)
		.split('/')
		.filter(Boolean)
		.map((segment) => {
			try {
				return decodeURIComponent(segment);
			} catch {
				throw HttpError.BadRequest('Malformed percent-encoding in URL path');
			}
		});
}

/** The value of a catch-all param: the remaining segments, without the literal suffix a suffixed catch-all claims. */
function matchCatchAll(
	patternSegment: { name: string; suffix: string },
	pathSegments: ParsedSegmentPath,
	index: number,
	joined: boolean,
): SegmentPathParams | null {
	const remainingSegments = pathSegments.slice(index);
	const { suffix } = patternSegment;
	if (suffix) {
		const last = remainingSegments.at(-1);
		if (!last || last.length <= suffix.length || !last.endsWith(suffix)) return null;
		remainingSegments[remainingSegments.length - 1] = last.slice(0, -suffix.length);
	}
	return { [patternSegment.name]: joined ? remainingSegments.join('/') : remainingSegments };
}

export function matchParsedSegmentPath<S extends SegmentPathSyntax>(
	pattern: SegmentPattern<S>,
	pathSegments: ParsedSegmentPath,
): MatchedParams<S> | null {
	const patternSegments = pattern.segments;
	const params: SegmentPathParams = {};
	const { catchAllValue } = syntaxOptions[pattern.syntax];

	for (const [index, patternSegment] of patternSegments.entries()) {
		if (patternSegment.kind === 'wildcard') {
			return params as MatchedParams<S>;
		}

		if (patternSegment.kind === 'catch-all') {
			const caught = matchCatchAll(patternSegment, pathSegments, index, catchAllValue === 'joined');
			return caught ? ({ ...params, ...caught } as MatchedParams<S>) : null;
		}

		const pathSegment = pathSegments[index];
		if (pathSegment === undefined) {
			return null;
		}

		if (patternSegment.kind === 'parameter') {
			const { suffix } = patternSegment;
			if (!suffix) {
				params[patternSegment.name] = pathSegment;
				continue;
			}
			if (pathSegment.length <= suffix.length || !pathSegment.endsWith(suffix)) return null;
			params[patternSegment.name] = pathSegment.slice(0, -suffix.length);
			continue;
		}

		if (patternSegment.value !== pathSegment) {
			return null;
		}
	}

	return pathSegments.length === patternSegments.length ? (params as MatchedParams<S>) : null;
}

/**
 * Matches one route syntax against a pathname and returns its captured parameters.
 *
 * @remarks
 * The pathname is split before percent-decoding, so an encoded slash remains
 * within its original segment. Malformed escapes throw an HTTP 400 {@link HttpError}.
 */
export function matchSegmentPath(
	pattern: string,
	pathname: string,
	syntax: 'filesystem' | 'api',
): SegmentPathParams | null;
export function matchSegmentPath(
	pattern: string,
	pathname: string,
	syntax: 'explicit' | 'websocket',
): Record<string, string> | null;
export function matchSegmentPath(
	pattern: string,
	pathname: string,
	syntax: SegmentPathSyntax,
): SegmentPathParams | null;
export function matchSegmentPath(
	pattern: string,
	pathname: string,
	syntax: SegmentPathSyntax,
): SegmentPathParams | null {
	return matchParsedSegmentPath(compileSegmentPattern(pattern, syntax), parseSegmentPath(pathname));
}

/**
 * Whether decoded path segments name a file under the output directory: none holds a slash or a backslash, which an
 * encoded `%2F` or `%5C` would put there, and none is `.` or `..`.
 *
 * @remarks
 * The build writes only such paths: a Generated File's listed paths and a Page's `paths` must be such paths, and a
 * request is a listed Generated File path only when its segments are one, so a catch-all can never receive Params
 * the build did not write the file from. A segment with a backslash would be a separator in a Windows output path.
 */
export function areFileSegments(segments: readonly string[]): boolean {
	return segments.every((segment) => !/[/\\]/u.test(segment) && segment !== '.' && segment !== '..');
}

/**
 * Builds a concrete pathname from a route pattern and its params.
 *
 * @remarks
 * The inverse of {@link matchSegmentPath}: it reads the pattern with the same
 * segment grammar, so `:id` never touches `:idx`, and a catch-all segment
 * (`[...name]` or, for explicit routes, `:...name`) expands to every value of
 * an array param or to a joined string. Params are decoded values, as a match
 * gives them, so each value is percent-encoded into the pathname: `café` is
 * `caf%C3%A9`, and matching the result gives `café` back. A catch-all value is
 * split at its slashes first, so `'a/b'` names two segments, while a slash in
 * any other param becomes `%2F`. A literal segment and a param suffix are kept as
 * written. A segment whose param is missing is kept verbatim, and a catch-all
 * with no values disappears from the pathname.
 */
export function buildSegmentPath(pattern: string, params: SegmentPathParams, syntax: SegmentPathSyntax): string {
	const options = syntaxOptions[syntax];
	const segments = normalizePathname(pattern)
		.split('/')
		.filter(Boolean)
		.flatMap((segment) => {
			const patternSegment = parsePatternSegment(segment, options);
			if (patternSegment.kind !== 'parameter' && patternSegment.kind !== 'catch-all') {
				return [segment];
			}

			const value = params[patternSegment.name];
			if (value === undefined) {
				return [segment];
			}

			const values = (Array.isArray(value) ? value : [value])
				.flatMap((item) => (patternSegment.kind === 'catch-all' ? String(item).split('/') : [String(item)]))
				.map(encodeURIComponent);
			if (!patternSegment.suffix || values.length === 0) return values;
			return [...values.slice(0, -1), `${values.at(-1)}${patternSegment.rawSuffix}`];
		})
		.filter((segment) => segment !== '');

	return normalizePathname(segments.join('/'));
}

/**
 * Returns a key that two patterns share when they match the same pathnames.
 *
 * @remarks
 * Parameter names and syntax are dropped, so `/blog/:slug` and `/blog/[id]` share a key, and a
 * bare catch-all shares one with a wildcard, since both take every remaining segment.
 */
export function segmentPathPatternKey(pattern: string, syntax: SegmentPathSyntax): string {
	const segments = parsePattern(pattern, syntax).map((segment) => {
		if (segment.kind === 'literal') return encodeURIComponent(segment.value);
		if (segment.kind === 'wildcard') return '[...]';
		const slot = segment.kind === 'catch-all' ? '[...]' : '[]';
		return `${slot}${encodeURIComponent(segment.suffix)}`;
	});
	return `/${segments.join('/')}`;
}
