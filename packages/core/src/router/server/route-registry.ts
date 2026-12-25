import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import { appLogger } from '../../global/app-logger.ts';
import { loadProductionTemplateRoutes } from '../../build/production-route-list.ts';
import type { EcoPagesAppConfig } from '../../config/internal-types.ts';
import type { PageParams, PageQuery } from '../../types/contracts.ts';
import { invariant } from '../../utils/invariant.ts';
import { requireAppRuntime } from '../../utils/app-runtime.ts';
import { isPathInside } from '../../utils/path-containment.ts';
import { findWorkspaceRoot } from '../../utils/workspace-root.ts';
import { isProductionRuntime } from '../../environment.ts';
import { hasKnownStaticExtension } from '../../utils/static-file-extensions.ts';
import {
	describeRoleForms,
	ENDPOINT_FILE_EXTENSIONS,
	findMisplacedRole,
	GENERATED_FILE_SCRIPT_EXTENSIONS,
	GENERATED_FILE_SUFFIXES,
	matchRoleSuffix,
	isPrivatePath,
} from '../../utils/file-roles.ts';
import { findContentType } from '../../utils/server-utils.module.ts';
import { normalizePathname } from '../../utils/path-pattern.ts';
import { parseSearchParams } from './parse-search-params.ts';
import { createRequestPath, type RequestPath } from './request-path.ts';
import { joinBasePath } from '../../utils/base-path.ts';
import { routePagePath } from '../../utils/page-format.ts';
import { findIntegrationForFile, findLongestExtension } from '../../plugins/find-integration-for-file.ts';
import {
	areFileSegments,
	buildSegmentPath,
	compileSegmentPattern,
	hasLiteralRouteExtension,
	matchParsedSegmentPath,
	readLiteralRouteExtension,
	segmentPathLooseness,
	segmentPathPatternKey,
	type ParsedSegmentPath,
	type SegmentPattern,
} from './segment-path-matcher.ts';

export type RouteKind = 'exact' | 'catch-all' | 'dynamic';
/**
 * What a Template Route file declares: a Page rendered to HTML, an endpoint file whose method handler exports
 * answer its requests, or a Generated File whose `content` the build writes as a file. Only `page` routes take part
 * in static generation.
 */
export type RouteRole = 'page' | 'endpoint' | 'file';
export type RouteParams = PageParams;
export type RouteQuery = PageQuery;

export type TemplateRoute = {
	readonly pathname: string;
	readonly kind: RouteKind;
	readonly role: RouteRole;
	readonly filePath: string;
	readonly paramNames: readonly string[];
};

export type RouteMatch = {
	readonly requestedPathname: string;
	readonly templateRoute: Pick<TemplateRoute, 'pathname' | 'kind' | 'role' | 'filePath'> &
		Partial<Pick<TemplateRoute, 'paramNames'>>;
	readonly params: RouteParams;
	readonly query: RouteQuery;
};

export type PathExpansion = {
	readonly pathname: string;
	readonly templateRoute: TemplateRoute;
	readonly params: RouteParams;
};

export type StaticPathExpansion = PathExpansion;

export type StaticGenerationRoute = {
	readonly requestUrl: string;
	readonly pathname: string;
	readonly templateRoute: TemplateRoute;
	readonly params: RouteParams;
};

export type PathsContext = {
	readonly appConfig: EcoPagesAppConfig;
	readonly runtimeOrigin: string;
};

export type RouteRegistryPageModule = {
	readonly paths?: (context: PathsContext) => Promise<Array<{ params: RouteParams }>>;
	/**
	 * The Page's Cache Strategy.
	 *
	 * @remarks
	 * `'dynamic'` Pages are omitted from Static Path Expansions (no HTML at Build-Time Rendering).
	 * When they declare `paths`, those Params are still listed for Page Browser Graph planning.
	 */
	readonly cache?: unknown;
};

export interface RouteRegistryPageModuleAdapter {
	loadPageModule(filePath: string): Promise<RouteRegistryPageModule>;
}

export type RouteRegistryOptions = {
	pagesDir: string;
	appConfig: EcoPagesAppConfig;
	origin: string;
	templatesExt: readonly string[];
	buildMode: boolean;
	pageModuleAdapter: RouteRegistryPageModuleAdapter;
};

const ROUTE_PRIORITY: Record<RouteKind, number> = {
	exact: 0,
	dynamic: 1,
	'catch-all': 2,
};

type RouteMatcher = {
	route: TemplateRoute;
	pattern: SegmentPattern<'filesystem'>;
	claimsFileExtension: boolean;
	/** Whether the route's final segment is a name of its own that ends in a known static extension, such as the Page `/node.js`. */
	namesFile: boolean;
};

function createRouteMatchers(routes: readonly TemplateRoute[]): RouteMatcher[] {
	return routes.map((route) => {
		const pattern = compileSegmentPattern(route.pathname, 'filesystem');
		const last = pattern.segments.at(-1);
		return {
			route,
			pattern,
			claimsFileExtension: hasLiteralRouteExtension(pattern, route.role),
			namesFile: last?.kind === 'literal' && last.value.includes('.') && hasKnownStaticExtension(last.value),
		};
	});
}

function findRouteMatch(matchers: readonly RouteMatcher[], segments: ParsedSegmentPath) {
	for (const { route, pattern } of matchers) {
		const params = matchParsedSegmentPath(pattern, segments);
		if (params) return { route, params };
	}
	return null;
}

/**
 * The matchers of the routes that may answer a request for a file name, in the order of the route list they come from:
 * the routes that claim a literal file extension and the routes whose final segment is a name of its own that ends in a
 * known static extension.
 *
 * @remarks
 * `matchers` is already in match order (`scanTemplateRoutes`: kind, then `compareSpecificity`), so these routes rank
 * against the others by the same rule as every other Filesystem Route and keep no order of their own. A Page named
 * `node.js.tsx` is the Page `/node.js/`, so a request for `/node.js` reaches it, though `.js` is a static asset
 * extension: the route spells the name, where `[slug]` would only match one. It also holds that path in the output,
 * which a public file of the same name cannot. A dotted name with another ending (`api.reference`) is no asset name, so
 * its route ranks as any other and a dynamic route above it still wins.
 */
function selectFileMatchers(matchers: readonly RouteMatcher[]): RouteMatcher[] {
	return matchers.filter(({ claimsFileExtension, namesFile }) => claimsFileExtension || namesFile);
}

/**
 * The real path of `filePath`.
 *
 * @remarks
 * A file removed since the scan listed it has no real path, and is judged by the path the scan gave.
 */
function realPathOf(filePath: string): string {
	try {
		return path.fromNative(fileSystem.realpath(filePath));
	} catch {
		return path.resolve(filePath);
	}
}

/**
 * The private paths of the pages directory (`isPrivatePath`), which the route scan prunes before it follows a link
 * into them or checks where one leads: a private folder holds no route, wherever it links.
 */
const PRIVATE_PATH_GLOBS = ['**/_*', '**/_*/**'];

/**
 * The one dot folder of the pages directory the route scan enters, so Endpoints and Generated Files can answer
 * Well-Known URIs (RFC 8615), such as `/.well-known/agent-skills/index.json`.
 *
 * @remarks
 * Any other dot folder, and a Page anywhere under this one, is not a route: the scan skips dot files as `fs.glob` does.
 */
const WELL_KNOWN_DIR = '.well-known';

export class RouteRegistry {
	private readonly fallbackOrigin: string;
	readonly appConfig: EcoPagesAppConfig;
	readonly pagesDir: string;
	readonly templatesExt: readonly string[];
	readonly buildMode: boolean;
	private readonly pageModuleAdapter: RouteRegistryPageModuleAdapter;
	private templateRouteList: TemplateRoute[] = [];
	private routeMatchers: RouteMatcher[] = [];
	private fileRouteMatchers: RouteMatcher[] = [];
	/** The Template Routes of the Pages that claim a literal extension (`/[slug].xml`), whose path `toPagePath()` never respells. */
	private literalPagePathnames = new Set<string>();
	private readonly reloadListeners = new Set<() => void>();
	/** The real workspace root, found on the first scan ({@link assertRoutedOnce}). */
	private workspaceRoot: string | undefined;
	/**
	 * The folders outside the pages directory that links in it lead to: the link's path by the folder's real path
	 * ({@link containsRouteSource}, {@link routePathsOf}).
	 *
	 * @remarks
	 * One real folder has one link: a second would route its files twice, which the scan refuses once the folder holds a route ({@link assertRoutedOnce}).
	 */
	private linkedFolders = new Map<string, string>();

	constructor(options: RouteRegistryOptions) {
		this.fallbackOrigin = options.origin;
		this.appConfig = options.appConfig;
		this.pagesDir = options.pagesDir;
		this.templatesExt = options.templatesExt;
		this.buildMode = options.buildMode;
		this.pageModuleAdapter = options.pageModuleAdapter;
	}

	get origin(): string {
		return this.appConfig.appRuntime?.origin ?? this.fallbackOrigin;
	}

	get templateRoutes(): readonly TemplateRoute[] {
		return this.templateRouteList;
	}

	/**
	 * True when `filePath` is the source file of a Page route.
	 */
	isPageFile(filePath: string): boolean {
		const resolved = path.resolve(filePath);
		return this.templateRouteList.some(
			(route) => route.role === 'page' && path.resolve(route.filePath) === resolved,
		);
	}

	/**
	 * Whether `filePath`, a path as a file watcher reports it, is in the pages directory or in a folder a link in it
	 * leads to, so that adding, editing or removing it can change the routes.
	 *
	 * @remarks
	 * A watcher reports a file of a linked folder by its real path, which lies outside the pages directory.
	 */
	containsRouteSource(filePath: string): boolean {
		const resolved = path.resolve(filePath);
		return (
			isPathInside(resolved, this.pagesDir) ||
			[...this.linkedFolders.keys()].some((folder) => isPathInside(resolved, folder))
		);
	}

	/**
	 * The paths under the pages directory that name `filePath`, a path a file watcher reported by its real path, through
	 * the links the scan followed: `[]` for a file in no linked folder.
	 *
	 * @remarks
	 * A route, its server module and its browser graph are named by the link path, so a change reported by the real path
	 * reaches them under this one.
	 */
	routePathsOf(filePath: string): string[] {
		const resolved = path.resolve(filePath);
		return [...this.linkedFolders]
			.filter(([folder]) => isPathInside(resolved, folder))
			.map(([folder, link]) => path.join(link, path.relative(folder, resolved)));
	}

	private get pageRoutes(): TemplateRoute[] {
		return this.templateRouteList.filter((route) => route.role === 'page');
	}

	/**
	 * @remarks
	 * Once the ledger is sealed, the app serves only what the build recorded, so the route list is required and the
	 * pages directory is never scanned.
	 */
	async init(): Promise<void> {
		const sealed = this.appConfig.appRuntime?.processedAssets.isSealed === true;
		const productionRoutes =
			sealed || isProductionRuntime()
				? loadProductionTemplateRoutes(this.appConfig, { required: sealed })
				: undefined;
		const routes = productionRoutes ?? (await this.scanTemplateRoutes());
		const matchers = createRouteMatchers(routes);
		const fileMatchers = selectFileMatchers(matchers);
		if (!productionRoutes) this.checkPublicAssets(fileMatchers);
		this.useTemplateRoutes(routes, matchers, fileMatchers);
		appLogger.debug('RouteRegistry initialized', this.templateRouteList);
	}

	/** Sets the routes in match order, parsing each pattern once instead of per request. */
	private useTemplateRoutes(
		routes: TemplateRoute[],
		matchers: readonly RouteMatcher[] = createRouteMatchers(routes),
		fileMatchers: readonly RouteMatcher[] = selectFileMatchers(matchers),
	): void {
		this.templateRouteList = routes;
		this.routeMatchers = [...matchers];
		this.fileRouteMatchers = [...fileMatchers];
		this.literalPagePathnames = new Set(
			fileMatchers
				.filter(({ route, claimsFileExtension }) => route.role === 'page' && claimsFileExtension)
				.map(({ route }) => route.pathname),
		);
	}

	/**
	 * The Site Path a Page is addressed at, `/docs/intro/` for `/docs/intro` ({@link routePagePath}), or `undefined`
	 * when the route is no Page or claims a literal extension, whose path is a file name.
	 *
	 * @remarks
	 * Static generation renders each Page on this path, and a request for another spelling of it is redirected here.
	 */
	pagePathOf(route: Pick<TemplateRoute, 'pathname' | 'role'>, pathname: string): string | undefined {
		if (route.role !== 'page') return undefined;
		return routePagePath(pathname, this.literalPagePathnames.has(route.pathname));
	}

	private checkPublicAssets(fileMatchers: readonly RouteMatcher[]): void {
		const publicDir = this.appConfig.absolutePaths?.publicDir;
		if (fileMatchers.length === 0 || !publicDir || !fileSystem.exists(publicDir)) return;
		for (const { name, isDirectory } of fileSystem.readdir(publicDir, { recursive: true })) {
			if (!isDirectory) this.assertNoPublicAssetClash(path.join(publicDir, name), fileMatchers);
		}
	}

	public assertNoPublicAssetClash(
		assetPath: string,
		fileMatchers: readonly RouteMatcher[] = this.fileRouteMatchers,
	): void {
		const file = path.relative(this.appConfig.absolutePaths.publicDir, assetPath);
		const match = findRouteMatch(fileMatchers, file.split('/'));
		if (match) {
			throw new Error(
				`${match.route.filePath} and ${assetPath} both claim "/${file}". Delete ${assetPath} if the route replaces it, or rename one of them.`,
			);
		}
	}

	async reload(): Promise<void> {
		await this.init();

		for (const listener of this.reloadListeners) {
			listener();
		}
	}

	onReload(listener: () => void): () => void {
		this.reloadListeners.add(listener);
		return () => {
			this.reloadListeners.delete(listener);
		};
	}

	/**
	 * Whether a request's final path segment names a static asset file, which only a route that claims
	 * the extension may answer.
	 *
	 * @remarks
	 * A segment without a dot has no extension, so `/api/html` and `/v1.2` are not asset names even
	 * though their only dot-free spelling matches an entry of the extension list.
	 */
	private isStaticAssetSegment(segment: string): boolean {
		return segment.includes('.') && hasKnownStaticExtension(segment);
	}

	/** Matches a Site Path, with the query of its request, against the Filesystem Routes. */
	matchPath(path: RequestPath, searchParams: URLSearchParams): RouteMatch | null {
		const requestedPathname = normalizePathname(path.pathname);
		const pathSegments = path.segments;
		const finalSegment = pathSegments.at(-1) ?? '';
		const fileMatch = finalSegment.includes('.') ? findRouteMatch(this.fileRouteMatchers, pathSegments) : null;
		const match =
			fileMatch ??
			(this.isStaticAssetSegment(finalSegment) ? null : findRouteMatch(this.routeMatchers, pathSegments));
		return (
			match && {
				requestedPathname,
				templateRoute: match.route,
				params: match.params,
				query: parseSearchParams(searchParams),
			}
		);
	}

	/**
	 * Orders two dynamic or two catch-all routes by the specificity of their
	 * pattern segments, including a literal suffix on a catch-all.
	 *
	 * @remarks
	 * Segments are compared from left to right because an earlier literal
	 * segment constrains a request more strongly than a later one, and a param
	 * with a literal suffix more strongly than a bare param. A longer
	 * pattern wins only after the shared segments tie. The pathname tie breaker
	 * keeps equal patterns deterministic without depending on discovery order.
	 */
	private compareSpecificity(left: TemplateRoute, right: TemplateRoute): number {
		const leftRanks = segmentPathLooseness(left.pathname, 'filesystem');
		const rightRanks = segmentPathLooseness(right.pathname, 'filesystem');
		const sharedLength = Math.min(leftRanks.length, rightRanks.length);

		for (let index = 0; index < sharedLength; index += 1) {
			if (leftRanks[index] !== rightRanks[index]) {
				return leftRanks[index]! - rightRanks[index]!;
			}
		}

		const lengthDifference = rightRanks.length - leftRanks.length;
		return lengthDifference !== 0 ? lengthDifference : left.pathname.localeCompare(right.pathname);
	}

	/**
	 * The pathnames a dynamic or catch-all Page's `paths` lists, each with its Params.
	 *
	 * @remarks
	 * A request goes to the route that ranks first for its path, so a path another route ranks above this one for,
	 * such as `/about` listed by `/[...slug]` beside `about.tsx`, is never this Page's. For a static Page, rendering it
	 * too would write a second file to the other route's output; for a Dynamic Page (`cache: 'dynamic'`), whose listed
	 * paths only plan Page Browser Graphs, no request for it would ever reach this Page. A Generated File's paths are
	 * checked the same way. The Params of an expansion are the ones the router matches for its path, not the listed
	 * ones, so a catch-all listed as `'a/b'` or `['a/b']` renders, like a request for `/a/b`, with `['a', 'b']`. A `.` or `..` segment, or one that holds a slash or a backslash (`%2F`, `%5C`, or `\` as
	 * written), is rejected rather than resolved: the request URL or the output file would resolve it to another path
	 * than the one the ownership check matched.
	 *
	 * @throws When `paths` lists a pathname no route serves, such as one that ends in a static asset extension, or one
	 * another route serves, naming both route files, or one with a segment that is not a plain name (see
	 * `areFileSegments()`).
	 */
	private async expandStaticPaths(
		route: TemplateRoute,
		listParams: NonNullable<RouteRegistryPageModule['paths']>,
		runtimeOrigin: string,
	): Promise<StaticPathExpansion[]> {
		const result = await listParams({
			appConfig: this.appConfig,
			runtimeOrigin,
		});
		return result.map(({ params: listed }) => {
			const pathname = buildSegmentPath(route.pathname, listed, 'filesystem');
			const requestPath = createRequestPath(pathname);
			invariant(
				areFileSegments(requestPath.segments),
				`${route.filePath}: "paths" lists "${pathname}", which has a "." or ".." segment or a segment with a slash or a backslash. List each segment as a plain name.`,
			);
			const match = this.matchPath(requestPath, new URLSearchParams());
			invariant(
				match !== null,
				`${route.filePath}: "paths" lists "${pathname}", which no Page route serves, as a request for it would not reach "${route.pathname}". Remove it from paths.`,
			);
			invariant(
				match.templateRoute.filePath === route.filePath,
				`${route.filePath}: "paths" lists "${pathname}", which ${match.templateRoute.filePath} serves. Remove it from paths, or rename one of the two routes.`,
			);
			return { pathname, templateRoute: route, params: match.params };
		});
	}

	private async listPathExpansions(
		input: { runtimeOrigin: string },
		options: {
			include: (pageModule: RouteRegistryPageModule) => boolean;
			requirePaths: boolean;
		},
	): Promise<readonly PathExpansion[]> {
		const expansions: PathExpansion[] = [];

		for (const route of this.pageRoutes) {
			if (route.kind === 'exact') {
				continue;
			}

			const pageModule = await this.pageModuleAdapter.loadPageModule(route.filePath);
			if (!options.include(pageModule)) {
				continue;
			}

			const listParams = pageModule.paths;

			if (options.requirePaths && this.buildMode) {
				invariant(listParams !== undefined, `[ecopages] Missing paths in ${route.filePath}`);
			}

			if (!listParams) {
				continue;
			}

			expansions.push(...(await this.expandStaticPaths(route, listParams, input.runtimeOrigin)));
		}

		return expansions;
	}

	async listStaticPathExpansions(input: { runtimeOrigin: string }): Promise<readonly StaticPathExpansion[]> {
		return this.listPathExpansions(input, {
			include: (pageModule) => pageModule.cache !== 'dynamic',
			requirePaths: true,
		});
	}

	/**
	 * Params of Dynamic Pages that declare `paths`, for Page Browser Graph planning.
	 *
	 * @remarks
	 * The return shape is {@link PathExpansion}, the same records `paths` produces. They are
	 * not Static Path Expansions: HTML still uses Request-Time Rendering. The build uses them so
	 * each Params list's graph scripts are in the production asset ledger.
	 */
	async listDynamicPagePathExpansions(input: { runtimeOrigin: string }): Promise<readonly PathExpansion[]> {
		return this.listPathExpansions(input, {
			include: (pageModule) => pageModule.cache === 'dynamic' && pageModule.paths !== undefined,
			requirePaths: false,
		});
	}

	/** The public URL a static Page renders on, the one a visitor requests: its page path under the Base Path. */
	private staticRequestUrl(runtimeOrigin: string, route: TemplateRoute, pathname: string): string {
		return `${runtimeOrigin}${joinBasePath(this.appConfig.basePath, this.pagePathOf(route, pathname) ?? pathname)}`;
	}

	async listStaticGenerationRoutes(input: { runtimeOrigin: string }): Promise<readonly StaticGenerationRoute[]> {
		const staticPathExpansions = await this.listStaticPathExpansions(input);

		return [
			...this.pageRoutes
				.filter((route) => route.kind === 'exact')
				.map((route) => ({
					requestUrl: this.staticRequestUrl(input.runtimeOrigin, route, route.pathname),
					pathname: route.pathname,
					templateRoute: route,
					params: {},
				})),
			...staticPathExpansions.map((route) => ({
				requestUrl: this.staticRequestUrl(input.runtimeOrigin, route.templateRoute, route.pathname),
				pathname: route.pathname,
				templateRoute: route.templateRoute,
				params: route.params,
			})),
		];
	}

	/**
	 * Classifies `file`, relative to the pages directory, as a Page, an endpoint file or a Generated File, or
	 * `undefined` when it is no route.
	 *
	 * @remarks
	 * Private files and `.server.*` and `.script.*` modules are not routes. Any other file with a role
	 * segment out of place fails the build, naming the file and the expected form. `roleSuffix` is the whole marker
	 * the route path drops.
	 */
	private classifyRouteFile(file: string): { role: RouteRole; roleSuffix?: string } | undefined {
		const match = matchRoleSuffix(file);
		if (isPrivatePath(file) || match?.role === 'server' || match?.role === 'script') {
			return undefined;
		}

		const misplacedRole = findMisplacedRole(file);
		invariant(
			misplacedRole === undefined,
			`${path.join(this.pagesDir, file)}: the "${misplacedRole}" role segment must come directly before a script extension, as in ${describeRoleForms()}. Rename the file, or prefix it with "_" to keep it out of routing.`,
		);
		if (!match) return { role: 'page' };
		if (match.role === 'api') return { role: 'endpoint', roleSuffix: match.suffix };
		this.assertGeneratedFileName(file, match.suffix);
		return { role: 'file', roleSuffix: match.suffix };
	}

	/**
	 * Fails a Generated File whose name the build cannot write: a `.file.tsx` or `.file.jsx` module, or a name with no
	 * literal file extension of a known content type before `.file.<ts|js>`.
	 *
	 * @remarks
	 * The extension is read before the route path drops a trailing `index`, so `docs/index.file.ts` fails instead of
	 * becoming `/docs`. A static host serves the written file by its extension alone, so an extension with no content
	 * type fails here instead of being served as `text/plain`.
	 */
	private assertGeneratedFileName(file: string, roleSuffix: string): void {
		const filePath = path.join(this.pagesDir, file);
		invariant(
			GENERATED_FILE_SCRIPT_EXTENSIONS.some((extension) => roleSuffix.endsWith(extension)),
			`${filePath}: a Generated File is a .file.ts or .file.js module; "${roleSuffix}" is reserved. Rename it to end in .file.ts or .file.js.`,
		);
		const pattern = compileSegmentPattern(normalizePathname(`/${file.slice(0, -roleSuffix.length)}`), 'filesystem');
		const extension = readLiteralRouteExtension(pattern);
		invariant(
			extension !== undefined,
			`${filePath}: a Generated File names the extension of the file it writes before "${roleSuffix}", as in llms.txt${roleSuffix} or [slug].md${roleSuffix}.`,
		);
		invariant(
			findContentType(`x.${extension}`) !== undefined,
			`${filePath}: ".${extension}" has no known content type, so a static host could not serve the file it writes. Use an extension such as .txt, .md, .json or .xml.`,
		);
	}

	private async scanTemplateRoutes(): Promise<TemplateRoute[]> {
		if (!fileSystem.exists(this.pagesDir)) {
			return [];
		}

		const realPagesDir = realPathOf(this.pagesDir);
		const linkedFolders = new Map<string, string>();
		const scannedFiles = await fileSystem.glob(
			[
				...[...this.templatesExt, ...ENDPOINT_FILE_EXTENSIONS, ...GENERATED_FILE_SUFFIXES].map(
					(ext) => `**/*${ext}`,
				),
				...[...ENDPOINT_FILE_EXTENSIONS, ...GENERATED_FILE_SUFFIXES].map(
					(ext) => `${WELL_KNOWN_DIR}/**/*${ext}`,
				),
			],
			{
				cwd: this.pagesDir,
				ignore: PRIVATE_PATH_GLOBS,
				followSymlinks: (link, realPath) => {
					if (isPathInside(realPath, realPagesDir)) return;
					const linkPath = path.join(this.pagesDir, link);
					this.assertInWorkspace(linkPath, realPath);
					linkedFolders.set(realPath, linkPath);
				},
			},
		);

		const templateRoutes: TemplateRoute[] = [];
		const routesByKey = new Map<string, { pathname: string; filePath: string }>();
		const routesByRealFile = new Map<string, { pathname: string; filePath: string }>();

		for await (const file of scannedFiles) {
			const classified = this.classifyRouteFile(file);
			if (!classified) {
				continue;
			}

			const { role, roleSuffix } = classified;
			const routePathname = this.getRoutePath(file, roleSuffix);
			const filePath = path.join(this.pagesDir, file);
			const kind = this.classifyRouteKind(file);

			const routeKey = segmentPathPatternKey(routePathname, 'filesystem');
			const duplicate = routesByKey.get(routeKey);
			if (duplicate?.filePath === filePath) {
				continue;
			}
			if (duplicate) {
				const route =
					duplicate.pathname === routePathname
						? `the route "${routePathname}"`
						: `the same route, "${duplicate.pathname}" and "${routePathname}"`;
				invariant(false, `${duplicate.filePath} and ${filePath} both define ${route}. Keep one of them.`);
			}
			routesByKey.set(routeKey, { pathname: routePathname, filePath });
			this.assertRoutedOnce(routesByRealFile, realPagesDir, { pathname: routePathname, filePath });
			const owner =
				role === 'page' && kind !== 'exact'
					? findIntegrationForFile(this.appConfig.integrations, filePath)
					: undefined;
			invariant(
				owner?.acceptsParams !== false,
				`${filePath}: ${findLongestExtension(owner?.extensions ?? [], filePath)} Pages cannot receive Params, so they cannot use dynamic route segments. Rename the file, or use an eco.page() Page from an Integration that supports paths.`,
			);

			templateRoutes.push({
				pathname: routePathname,
				kind,
				role,
				filePath,
				paramNames: this.getParamNames(routePathname),
			});
		}

		this.useLinkedFolders(linkedFolders);
		return templateRoutes.sort((left, right) => {
			const priorityDifference = ROUTE_PRIORITY[left.kind] - ROUTE_PRIORITY[right.kind];
			if (priorityDifference !== 0) {
				return priorityDifference;
			}

			if (left.kind !== 'exact') {
				return this.compareSpecificity(left, right);
			}

			if (left.pathname === '/') {
				return -1;
			}

			if (right.pathname === '/') {
				return 1;
			}

			return left.pathname.localeCompare(right.pathname);
		});
	}

	/**
	 * Fails when the route file at `route.filePath` is a file outside the workspace, or a file another route reached
	 * through a link.
	 *
	 * @remarks
	 * A file is identified by its real path, as Node and Vite identify it, so a linked folder under the pages
	 * directory routes its files under the link path, and the build keys their modules by the real one
	 * (`SourceKeys.pathKeys`). A link out of the pages directory routes only files inside the workspace, the rule the dev
	 * server serves files by (`findWorkspaceRoot`). A linked folder is checked before the scan enters it, and a linked
	 * file here. One file reached through two links would serve two routes, which fails as two files of one route do.
	 */
	private assertRoutedOnce(
		routesByRealFile: Map<string, { pathname: string; filePath: string }>,
		realPagesDir: string,
		route: { pathname: string; filePath: string },
	): void {
		const realFile = realPathOf(route.filePath);
		if (!isPathInside(realFile, realPagesDir)) this.assertInWorkspace(route.filePath, realFile);
		const other = routesByRealFile.get(realFile);
		invariant(
			other === undefined,
			`${other?.filePath} and ${route.filePath} are one file, ${realFile}, reached through links, so it would serve both "${other?.pathname}" and "${route.pathname}". Keep one link.`,
		);
		routesByRealFile.set(realFile, route);
	}

	/** Fails when `linkPath`, a path under the pages directory, leads to `realPath` outside the workspace. */
	private assertInWorkspace(linkPath: string, realPath: string): void {
		const workspaceRoot = (this.workspaceRoot ??= findWorkspaceRoot(this.appConfig.rootDir));
		invariant(
			isPathInside(realPath, workspaceRoot),
			`${linkPath} leads to ${realPath}, outside the workspace root ${workspaceRoot}: the nearest folder at or above the app with pnpm-workspace.yaml, lerna.json or a package.json that declares workspaces. Ecopages routes only files inside the workspace, as the dev server serves them. Move the folder into the workspace, or remove the link.`,
		);
	}

	/**
	 * @remarks
	 * The watcher watches the source directory, and a linked folder outside it only once recorded, so each is recorded
	 * as a watch path: a file added there then refreshes the routes in `ecopages dev` without a restart.
	 */
	private useLinkedFolders(linkedFolders: Map<string, string>): void {
		this.linkedFolders = linkedFolders;
		if (linkedFolders.size === 0) return;
		const buildInputIndex = requireAppRuntime(this.appConfig).build?.buildInputIndex;
		for (const folder of linkedFolders.keys()) buildInputIndex?.recordWatchPath(folder);
	}

	/**
	 * @remarks
	 * Strips the longest template extension the file ends with, so `about.kita.tsx` keeps no
	 * `.kita` part when `.tsx` is also registered, and `my.html-tips.html` keeps its name. An
	 * endpoint or a Generated File strips its whole marker, so `users.api.tsx` is `/users` even when `.tsx` is a
	 * template extension, and `llms.txt.file.ts` is `/llms.txt`. `file` is relative to the pages directory and uses
	 * `/`, as `fileSystem.glob` returns it.
	 */
	private getRoutePath(file: string, roleSuffix: string | undefined): string {
		const extension = roleSuffix ?? findLongestExtension(this.templatesExt, file) ?? '';
		const cleanedRoute = file.slice(0, file.length - extension.length).replace(/\/?index$/, '');

		return normalizePathname(`/${cleanedRoute}`);
	}

	/**
	 * @param file - Path relative to the pages directory, so brackets in the project path do not
	 * make every route dynamic.
	 */
	private classifyRouteKind(file: string): RouteKind {
		if (file.includes('[...')) {
			return 'catch-all';
		}

		if (file.includes('[') && file.includes(']')) {
			return 'dynamic';
		}

		return 'exact';
	}

	private getParamNames(routePathname: string): string[] {
		const matches = routePathname.match(/\[(?:\.\.\.)?([^\]]+)\]/g);
		return matches ? matches.map((match) => match.replace(/^\[(?:\.\.\.)?/, '').replace(/\]$/, '')) : [];
	}
}
