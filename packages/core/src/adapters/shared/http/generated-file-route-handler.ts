import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import { isProductionRuntime } from '../../../environment.ts';
import type { RouteMatch, RouteParams, RouteRegistry, TemplateRoute } from '../../../router/server/route-registry.ts';
import {
	areFileSegments,
	buildSegmentPath,
	compileSegmentPattern,
	readLiteralRouteExtension,
	type ParsedSegmentPath,
} from '../../../router/server/segment-path-matcher.ts';
import { isGeneratedFile, type GeneratedFile } from '../../../types/generated-file.ts';
import { createRequestPath, type RequestPath } from '../../../router/server/request-path.ts';
import { joinBasePath } from '../../../utils/base-path.ts';
import { invariant } from '../../../utils/invariant.ts';
import { appLogger } from '../../../global/app-logger.ts';
import { createFileResponse, serveDistFile } from './dist-file-handler.ts';

export type GeneratedFileRouteHandlerOptions = {
	/** The build output Generated Files are written to and served from in production. */
	staticOutputDir?: string;
	/** The server-module loader Pages use, so a dev save drops the cached module. */
	importServerModule: (filePath: string) => Promise<Record<string, unknown>>;
	appConfig: EcoPagesAppConfig;
	/**
	 * The app's not-found response, which a path the Generated File does not list gets in development, as the
	 * build output's 404 answers it in production. It never serves a file from disk, which could be an earlier
	 * build's output of a path no longer listed.
	 */
	notFound: (request: Request, requestPath: RequestPath) => Promise<Response>;
	/**
	 * Files production serves in place of the written file of the same path, by that path relative to
	 * `staticOutputDir` (`renderRuntimeBaseUrlFiles`).
	 */
	memoryFiles?: ReadonlyMap<string, Buffer>;
};

type GeneratedFileRoute = Pick<TemplateRoute, 'pathname' | 'filePath' | 'kind'>;

/**
 * A listed path as the build writes it: its URL, its decoded segments and the Params its route matched.
 *
 * @remarks
 * The build writes the file the segments name, and development compares a request's segments with them, so both
 * expand a listed path the same way: a catch-all listed as one string such as `'guides/intro'` names two segments.
 */
type ListedFile = { url: URL; segments: ParsedSegmentPath; params: RouteParams };

/**
 * The `eco.file()` declaration a Generated File module exports as its default.
 *
 * @throws When the default export is not an `eco.file()` result, or `paths` does not match the route's kind: an exact
 * route omits it, a dynamic or catch-all route needs it.
 */
function readGeneratedFile(module: Record<string, unknown>, route: GeneratedFileRoute): GeneratedFile {
	const declared = module.default;
	invariant(
		isGeneratedFile(declared),
		`${route.filePath}: a Generated File exports eco.file({ content }) as its default export.`,
	);
	invariant(
		route.kind === 'exact' ? declared.paths === undefined : declared.paths !== undefined,
		route.kind === 'exact'
			? `${route.filePath}: "${route.pathname}" has no Params, so its eco.file() takes no paths. Remove paths.`
			: `${route.filePath}: "${route.pathname}" has Params, so its eco.file() needs paths that list the Params to write.`,
	);
	return declared;
}

/**
 * Runs a Generated File's own `paths` or `content`, naming the file in any error it throws, since the build reports
 * the error away from the module that raised it.
 */
async function naming<T>(route: GeneratedFileRoute, hook: 'paths' | 'content', run: () => T | Promise<T>): Promise<T> {
	try {
		return await run();
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		throw new Error(`${route.filePath}: ${hook} failed: ${message}`, { cause: error });
	}
}

/**
 * Expands every path a Generated File lists and checks each as the build does: its decoded segments must be file
 * segments of a path the route itself owns, and no two entries may name the same file.
 */
async function listFiles(
	router: RouteRegistry,
	route: GeneratedFileRoute,
	declared: GeneratedFile,
	runtimeOrigin: string,
): Promise<ListedFile[]> {
	const paths = declared.paths;
	const entries = paths
		? await naming(route, 'paths', () => paths({ appConfig: router.appConfig, runtimeOrigin }))
		: [{ params: {} }];
	const files = new Set<string>();
	return entries.map(({ params }) => {
		const url = new URL(runtimeOrigin);
		url.pathname = buildSegmentPath(route.pathname, params, 'filesystem');
		const requestPath = createRequestPath(url.pathname);
		const { segments } = requestPath;
		const match = router.matchPath(requestPath, url.searchParams);
		invariant(
			match?.templateRoute.filePath === route.filePath && areFileSegments(segments),
			`${route.filePath}: "${url.pathname}" is not a file path owned by this Generated File.`,
		);
		const file = segments.join('/');
		invariant(!files.has(file), `${route.filePath}: "paths" lists "/${file}" more than once.`);
		files.add(file);
		return { url, segments, params: match.params };
	});
}

function describeValue(value: unknown): string {
	if (value === null) return 'null';
	if (typeof value !== 'object') return typeof value === 'number' ? String(value) : typeof value;
	if (Array.isArray(value)) return 'an array';
	const name: unknown = Object.getPrototypeOf(value)?.constructor?.name;
	return typeof name === 'string' && name !== '' && name !== 'Object' ? `a ${name}` : 'an object';
}

/**
 * Fails when `value` is not a JSON value `JSON.stringify` writes as it is: null, a boolean, a finite number, a string,
 * an array of those, or a plain object of those, in which an `undefined` property is left out.
 *
 * @remarks
 * `eco.file()` cannot see the file name, so its type admits a JSON value on every route, and a value its type rejects
 * can still come from JavaScript or an `any`. A `Map`, a class instance or a `Response` would serialise to `{}`, and a
 * function to nothing, so each fails here, naming where it sits, instead of writing a file that looks valid.
 */
function assertJsonValue(value: unknown, at: string, ancestors: Set<object>, filePath: string): void {
	const fail = (what: string) => {
		throw new Error(`${filePath}: content returned ${what} at ${at}, which is not a JSON value.`);
	};
	if (value === null || typeof value === 'string' || typeof value === 'boolean') return;
	if (typeof value === 'number') {
		if (!Number.isFinite(value)) fail(String(value));
		return;
	}
	if (typeof value !== 'object') return fail(typeof value);
	if (ancestors.has(value)) return fail('a circular reference');
	ancestors.add(value);
	if (Array.isArray(value)) {
		value.forEach((item, index) => assertJsonValue(item, `${at}[${index}]`, ancestors, filePath));
	} else {
		const prototype = Object.getPrototypeOf(value);
		if (prototype !== Object.prototype && prototype !== null) fail(describeValue(value));
		for (const [key, item] of Object.entries(value)) {
			if (item !== undefined) assertJsonValue(item, `${at}.${key}`, ancestors, filePath);
		}
	}
	ancestors.delete(value);
}

/**
 * The bytes a Generated File writes for what its `content` returned: a string as UTF-8, bytes as they are, and on a
 * `.json` route any other JSON value serialised.
 */
function toFileBytes(content: unknown, route: GeneratedFileRoute): Buffer {
	if (typeof content === 'string') return Buffer.from(content, 'utf8');
	if (content instanceof Uint8Array) return Buffer.from(content);
	const extension = readLiteralRouteExtension(compileSegmentPattern(route.pathname, 'filesystem'))?.toLowerCase();
	invariant(
		extension === 'json',
		`${route.filePath}: content returned ${describeValue(content)}; a .${extension} Generated File takes a string or a Uint8Array, and only a .json one takes a JSON value.`,
	);
	assertJsonValue(content, '$', new Set(), route.filePath);
	return Buffer.from(JSON.stringify(content), 'utf8');
}

/**
 * Writes Generated Files at build, and answers requests matched to them.
 *
 * @remarks
 * Production serves the file the build wrote, by pathname, and never imports the module, so a deploy may hold no
 * sources. Development calls `content` on every request instead.
 */
export class GeneratedFileRouteHandler {
	private readonly staticOutputDir: GeneratedFileRouteHandlerOptions['staticOutputDir'];
	private readonly importServerModule: GeneratedFileRouteHandlerOptions['importServerModule'];
	private readonly appConfig: EcoPagesAppConfig;
	private readonly notFound: GeneratedFileRouteHandlerOptions['notFound'];
	private readonly memoryFiles: GeneratedFileRouteHandlerOptions['memoryFiles'];

	constructor({
		staticOutputDir,
		importServerModule,
		appConfig,
		notFound,
		memoryFiles,
	}: GeneratedFileRouteHandlerOptions) {
		this.staticOutputDir = staticOutputDir;
		this.importServerModule = importServerModule;
		this.appConfig = appConfig;
		this.notFound = notFound;
		this.memoryFiles = memoryFiles;
	}

	private requireStaticOutputDir(): string {
		invariant(
			this.staticOutputDir !== undefined,
			'Writing or serving a Generated File requires the build output directory.',
		);
		return this.staticOutputDir;
	}

	private requireRouter(): RouteRegistry {
		const router = this.appConfig.appRuntime?.router;
		invariant(router != null, 'Serving a Generated File requires the Route Registry.');
		return router;
	}

	private async load(route: GeneratedFileRoute): Promise<GeneratedFile> {
		return readGeneratedFile(await this.importServerModule(route.filePath), route);
	}

	private async render(route: GeneratedFileRoute, declared: GeneratedFile, listed: ListedFile): Promise<Buffer> {
		const content = await naming(route, 'content', () =>
			declared.content({ params: listed.params, appConfig: this.appConfig }),
		);
		return toFileBytes(content, route);
	}

	/**
	 * Writes the file of each path every Generated File lists.
	 *
	 * @remarks
	 * The build runs it after Pages, public files and the Sitemap are written, so a path one of them, or another
	 * Generated File, already wrote fails the build naming both, as does a path under one of them or a folder in its
	 * place. The framework defaults (built-in error pages, default `robots.txt`) are written after it, so a Generated
	 * File replaces them.
	 */
	async writeFiles(router: RouteRegistry, runtimeOrigin: string): Promise<void> {
		for (const route of router.templateRoutes) {
			if (route.role !== 'file') continue;
			const staticOutputDir = this.requireStaticOutputDir();
			const declared = await this.load(route);
			for (const listed of await listFiles(router, route, declared, runtimeOrigin)) {
				const output = path.resolve(staticOutputDir, ...listed.segments);
				const taken = [output, ...this.ancestorsWithin(staticOutputDir, output)].find(
					(candidate, index) =>
						fileSystem.exists(candidate) && (index === 0 || !fileSystem.isDirectory(candidate)),
				);
				invariant(
					path.isWithin(staticOutputDir, output) && taken === undefined,
					`${route.filePath}: the Generated File "${listed.url.pathname}" collides with ${taken ?? output}.`,
				);
				fileSystem.write(output, await this.render(route, declared, listed));
			}
		}
	}

	/**
	 * Renders again each written file whose bytes hold `recordedBaseUrl`, by its path relative to the output
	 * directory, for a production start whose `baseUrl` is another origin.
	 *
	 * @remarks
	 * `content` reads the start's `baseUrl` (`appConfig.baseUrl`, `getBaseUrl()`, `toAbsoluteUrl()`), so the result
	 * links the origin the start serves. A file that does not hold the recorded origin cannot depend on it, so it is
	 * neither run nor held in memory, and a file the start's `paths` lists but the build never wrote is left out, as
	 * production serves only what the build wrote. The recorded origin can also be authored text, such as an example
	 * URL in a page's Markdown, and some `content` can run only at build, such as one that reads its source through a
	 * Processor, which a start sets up none of. When `content` fails here, every file of its route keeps its written
	 * bytes, which is what the build served too; that is logged at debug level, since such a file fails on every
	 * start.
	 */
	async renderFilesForBaseUrl(router: RouteRegistry, recordedBaseUrl: string): Promise<Map<string, Buffer>> {
		const staticOutputDir = this.requireStaticOutputDir();
		const rendered = new Map<string, Buffer>();
		for (const route of router.templateRoutes) {
			if (route.role !== 'file') continue;
			try {
				const declared = await this.load(route);
				const files: [string, Buffer][] = [];
				for (const listed of await listFiles(router, route, declared, router.origin)) {
					const output = path.resolve(staticOutputDir, ...listed.segments);
					if (!fileSystem.exists(output) || fileSystem.isDirectory(output)) continue;
					if (!fileSystem.readFileAsBuffer(output).includes(recordedBaseUrl)) continue;
					files.push([listed.segments.join('/'), await this.render(route, declared, listed)]);
				}
				for (const [file, bytes] of files) rendered.set(file, bytes);
			} catch (error) {
				const reason = error instanceof Error ? error.message : String(error);
				appLogger.debug(
					`${route.filePath}: could not render its Generated Files for ${this.appConfig.baseUrl}, so they keep the links to ${recordedBaseUrl} the build wrote. ${reason}`,
				);
			}
		}
		return rendered;
	}

	/** The folders between `root` and `file`, nearest first, which must be folders for `file` to be written. */
	private ancestorsWithin(root: string, file: string): string[] {
		const ancestors: string[] = [];
		for (let dir = path.dirname(file); path.isWithin(root, dir) && dir !== root; dir = path.dirname(dir)) {
			ancestors.push(dir);
		}
		return ancestors;
	}

	private async findListed(
		route: GeneratedFileRoute,
		segments: ParsedSegmentPath,
	): Promise<{ declared: GeneratedFile; listed: ListedFile } | undefined> {
		const declared = await this.load(route);
		const router = this.requireRouter();
		const requested = segments.join('/');
		const listed = (await listFiles(router, route, declared, router.origin)).find(
			(candidate) => candidate.segments.join('/') === requested,
		);
		return listed && { declared, listed };
	}

	/**
	 * Answers a GET or HEAD for a Generated File's path the way the build output answers it, or `undefined` when the
	 * file does not exist: not written by the build in production, not listed by `paths` in development.
	 *
	 * @remarks
	 * Markdown negotiation answers with a twin only when this returns a response, so a Page whose twin is not listed
	 * keeps its HTML. A path whose decoded segments are not file segments is never a file. Development reads
	 * `paths` once and calls `content` on each request, so an edit shows
	 * without a restart and a list the build would reject fails here too; a requested path matches a listed one by
	 * its decoded segments, so every spelling of a listed path counts, as production serves the file each spelling
	 * decodes to. The response carries the content type of the extension and the file's ETag, as `ecopages start`
	 * serves it; its cache headers are development's, and it is never gzipped.
	 */
	async answerFile(match: RouteMatch, request: Request, requestPath: RequestPath): Promise<Response | undefined> {
		const { segments } = requestPath;
		if (!areFileSegments(segments)) return undefined;
		if (isProductionRuntime()) {
			const output = path.resolve(this.requireStaticOutputDir(), ...segments);
			if (!fileSystem.exists(output) || fileSystem.isDirectory(output)) return undefined;
			return await serveDistFile(request, requestPath.pathname, {
				distDir: this.requireStaticOutputDir(),
				watchMode: false,
				memoryFiles: this.memoryFiles,
			});
		}
		const route = match.templateRoute;
		const found = await this.findListed(route, segments);
		if (!found) return undefined;
		return createFileResponse(
			request,
			found.listed.segments.join('/'),
			await this.render(route, found.declared, found.listed),
			{ watchMode: true },
		);
	}

	/**
	 * The text of the Generated File whose own name is a Site Path, or `undefined` when there is none, for an error
	 * page that a Generated File such as `404.html.file.ts` replaces.
	 *
	 * @remarks
	 * Only an exact route counts. A dynamic one, such as `[name].html.file.ts`, matches `/403.html` whether or not its
	 * `paths` lists it, and in production the file there can be the built-in error page the build wrote, whose text
	 * would then replace the message of the error.
	 */
	async readFile(pathname: string): Promise<string | undefined> {
		const router = this.requireRouter();
		const requestPath = createRequestPath(pathname);
		const match = router.matchPath(requestPath, new URLSearchParams());
		if (match?.templateRoute.role !== 'file' || match.templateRoute.kind !== 'exact') return undefined;
		const url = new URL(joinBasePath(this.appConfig.basePath, pathname), router.origin);
		const response = await this.answerFile(match, new Request(url), requestPath);
		return await response?.text();
	}

	/** Answers a request matched to a Generated File: only GET and HEAD are allowed, and a path with no file is a 404. */
	async handleMatch(match: RouteMatch, request: Request, requestPath: RequestPath): Promise<Response> {
		const method = request.method.toUpperCase();
		if (method !== 'GET' && method !== 'HEAD') {
			return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
		}
		return (await this.answerFile(match, request, requestPath)) ?? (await this.notFound(request, requestPath));
	}
}
