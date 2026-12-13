import { STATUS_MESSAGE } from '../../../constants.ts';
import { appLogger } from '../../../global/app-logger.ts';
import { fileSystem } from '@ecopages/file-system';
import { path } from '@ecopages/file-system/path';
import {
	HASHED_BROWSER_ASSET_INDEX_FILENAME,
	hashBrowserAssetBytes,
	isHashedBrowserAsset,
} from '../../../assets/hashed-browser-asset.ts';
import { ServerUtils } from '../../../utils/server-utils.module.ts';
import { collapseRequestPathname } from '../../../utils/page-format.ts';

export type ServeDistFileOptions = {
	distDir: string;
	watchMode: boolean;
	resolveExportedPages?: boolean;
	staticFilesOnly?: boolean;
	/**
	 * Files served in place of the file of the same path under `distDir`, by that path relative to it with forward
	 * slashes, such as the build files a start renders again for its own `baseUrl` (`renderRuntimeBaseUrlFiles`).
	 */
	memoryFiles?: ReadonlyMap<string, Buffer>;
	notFound?: (request: Request) => Response | Promise<Response>;
};

/**
 * Serves one request from an application's emitted `dist` directory, at the file its Site Path names.
 *
 * @remarks
 * `sitePathname` is the raw pathname below the Base Path, so the output stays laid out from the site root whatever
 * Base Path it is served under.
 *
 * The runtime fallback and static preview share path validation, file lookup, cache headers, ETags, and gzip
 * negotiation. Callers provide their own 404 so runtime requests can render an error Page while preview reads
 * the exported `404.html`.
 */
export async function serveDistFile(
	request: Request,
	sitePathname: string,
	options: ServeDistFileOptions,
): Promise<Response> {
	const method = request.method.toUpperCase();
	if (method !== 'GET' && method !== 'HEAD') return createMethodNotAllowedResponse();

	const distDir = path.resolve(options.distDir);
	const target = resolveRequestTarget(sitePathname, distDir);
	if (!target) {
		return createBadRequestResponse(method);
	}

	const { pathname, requestedPath, outputPath } = target;
	const memoryFile = outputPath === undefined ? undefined : options.memoryFiles?.get(outputPath);
	if (outputPath !== undefined && memoryFile) {
		return createFileResponse(request, outputPath, memoryFile, { watchMode: options.watchMode });
	}
	const candidate =
		requestedPath === undefined ? undefined : findDistFile({ pathname, requestedPath }, options, distDir);
	const redirect =
		candidate && requestedPath
			? redirectToExportedPage(request, sitePathname, requestedPath, candidate)
			: undefined;
	if (redirect) return redirect;
	const response = candidate
		? await createDistFileResponse(
				candidate,
				ServerUtils.getContentType(candidate),
				request,
				options.watchMode,
				distDir,
			)
		: null;
	if (!response) {
		return await createNotFoundResponse(request, options, distDir, method);
	}

	return method === 'HEAD' ? responseWithoutBody(response) : response;
}

function createMethodNotAllowedResponse(): Response {
	return new Response('Method Not Allowed', {
		status: 405,
		headers: { Allow: 'GET, HEAD', 'Content-Type': 'text/plain' },
	});
}

/** A request's decoded pathname, and the file under the served directory it names, if any, absolute and relative. */
type RequestTarget = { pathname: string; requestedPath?: string; outputPath?: string };

/**
 * Decodes the request path segment by segment.
 *
 * @remarks
 * A segment whose decoded text holds a slash or a backslash, which an encoded `%2F` or `%5C` puts there, names no
 * file: decoding the whole path would let `/docs/a%2Fb.md` read `docs/a/b.md`, a spelling a static host would not
 * serve, and a route's file would answer for Params its build never listed. Other percent-encoded names still match
 * their file. A malformed escape, or a path that leaves the directory, is a bad request.
 */
function resolveRequestTarget(sitePathname: string, distDir: string): RequestTarget | undefined {
	let segments: string[];
	try {
		segments = sitePathname.split('/').map((segment) => decodeURIComponent(segment));
	} catch {
		return undefined;
	}
	const pathname = segments.join('/');
	if (segments.some((segment) => /[/\\]/u.test(segment))) return { pathname };

	const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
	const requestedPath = path.resolve(distDir, relativePath);
	return path.isWithin(distDir, requestedPath)
		? { pathname, requestedPath, outputPath: path.fromNative(path.relative(distDir, requestedPath)) }
		: undefined;
}

/**
 * Redirects a request for an exported Page to the spelling its file answers, as a static host does: `/x` to `/x/`
 * when it found `x/index.html`, and `/x/` to `/x` when it found `x.html`.
 *
 * @remarks
 * The build writes a Page as `<page>/index.html`, so the redirect leads to the URL the Page is addressed at, and a
 * site root has no other spelling. A flat `x.html`, such as one from the public folder, is answered at `/x` when no
 * Page holds the path. A 308 keeps the method, and the query is kept. A file the request names as it is, such as
 * `/llms.txt`, is never redirected. The request's whole pathname is compared with the canonical one, Base Path
 * included, so `/site//guide/` leads to `/site/guide/` as the runtime does; repeated slashes are collapsed, so
 * `//docs` leads to `/docs/`, never to the host `docs`.
 */
function redirectToExportedPage(
	request: Request,
	sitePathname: string,
	requestedPath: string,
	candidate: string,
): Response | undefined {
	if (candidate === requestedPath || sitePathname === '/') return undefined;
	const directoryIndex = path.basename(candidate) === 'index.html' && candidate !== `${requestedPath}.html`;
	const { pathname: requestPathname, search } = new URL(request.url);
	const collapsed = collapseRequestPathname(requestPathname).replace(/\/+$/u, '');
	const location = directoryIndex ? `${collapsed}/` : collapsed;
	if (location === requestPathname) return undefined;
	return new Response(null, { status: 308, headers: { Location: `${location}${search}` } });
}

function isFile(filePath: string): boolean {
	return fileSystem.exists(filePath) && !fileSystem.isDirectory(filePath);
}

/**
 * The exported file a request names: the file itself, then `<path>/index.html`, then `<path>.html`
 * ({@link ServerUtils.resolveStaticFilePath}), or, for a path with a trailing slash, its directory index first.
 *
 * @remarks
 * An `index.html` is the directory index of the folder it sits in, never the Page of a path ending in `index`, so
 * `/index`, `/index/` and `/docs/index` find only a Page written at that path (`index/index.html`) and are a 404
 * otherwise, as in `ecopages dev` and `ecopages start`, where no route matches them.
 */
function resolveExportedPage(pathname: string, requestedPath: string): string | undefined {
	const directoryIndex = path.join(requestedPath, 'index.html');
	if (pathname.endsWith('/') && isFile(directoryIndex)) return directoryIndex;
	if (path.basename(requestedPath) === 'index') return [requestedPath, directoryIndex].find(isFile);
	return ServerUtils.resolveStaticFilePath(requestedPath);
}

/**
 * Resolves a requested file only when its real path remains inside the served directory.
 *
 * @remarks
 * This keeps an in-root symbolic link working while rejecting a link to output stored beside the client directory.
 */
function findDistFile(
	{ pathname, requestedPath }: Required<Omit<RequestTarget, 'outputPath'>>,
	options: ServeDistFileOptions,
	distDir: string,
): string | undefined {
	if (options.staticFilesOnly && !ServerUtils.hasKnownStaticExtension(pathname)) {
		return undefined;
	}

	const candidate = options.resolveExportedPages
		? resolveExportedPage(pathname, requestedPath)
		: fileSystem.exists(requestedPath) && !fileSystem.isDirectory(requestedPath)
			? requestedPath
			: undefined;

	if (!candidate || path.basename(candidate) === HASHED_BROWSER_ASSET_INDEX_FILENAME) return undefined;
	return isRealPathInside(distDir, candidate) ? candidate : undefined;
}

async function createNotFoundResponse(
	request: Request,
	options: ServeDistFileOptions,
	distDir: string,
	method: string,
): Promise<Response> {
	const response = options.notFound
		? await options.notFound(request)
		: await createDistNotFoundResponse(request, distDir);
	return method === 'HEAD' ? responseWithoutBody(response) : response;
}

function createBadRequestResponse(method: string): Response {
	return new Response(method === 'HEAD' ? null : 'Invalid path', {
		status: 400,
		headers: { 'Content-Type': 'text/plain' },
	});
}

async function createDistNotFoundResponse(request: Request, distDir: string): Promise<Response> {
	const notFoundPath = path.join(distDir, '404.html');
	if (
		fileSystem.exists(notFoundPath) &&
		!fileSystem.isDirectory(notFoundPath) &&
		isRealPathInside(distDir, notFoundPath)
	) {
		const body = request.method === 'HEAD' ? null : fileSystem.readFileAsBuffer(notFoundPath);
		return new Response(body as unknown as BodyInit | null, {
			status: 404,
			headers: { 'Content-Type': 'text/html' },
		});
	}

	return new Response(request.method === 'HEAD' ? null : STATUS_MESSAGE[404], {
		status: 404,
		headers: { 'Content-Type': 'text/plain' },
	});
}

function isRealPathInside(root: string, candidate: string): boolean {
	try {
		return path.isWithin(fileSystem.realpath(root), fileSystem.realpath(candidate));
	} catch {
		return false;
	}
}

async function createDistFileResponse(
	filePath: string,
	contentType: string,
	request: Request,
	watchMode: boolean,
	distDir: string,
): Promise<Response | null> {
	try {
		const gzipPath = `${filePath}.gz`;
		const gzipEligible = !watchMode && (contentType === 'text/javascript' || contentType === 'text/css');
		const hasGzipVariant = gzipEligible && fileSystem.exists(gzipPath) && isRealPathInside(distDir, gzipPath);
		const useGzip = hasGzipVariant && acceptsGzip(request.headers.get('Accept-Encoding'));
		const file = fileSystem.readFileAsBuffer(useGzip ? gzipPath : filePath);
		return createFileResponse(request, filePath, file, {
			watchMode,
			contentType,
			headers: {
				...(useGzip ? { 'Content-Encoding': 'gzip' } : {}),
				...(hasGzipVariant ? { Vary: 'Accept-Encoding' } : {}),
			},
		});
	} catch (error) {
		const errorDetails = error instanceof Error ? error : new Error(String(error));
		const errorCode = getErrorCode(error);
		if (errorCode === 'ENOENT') {
			appLogger.debug('File not found', filePath);
		} else {
			appLogger.error('Error reading file', filePath, errorDetails);
		}
		return null;
	}
}

/** The responses {@link createFileResponse} made, which carry a file's exact bytes. */
const fileResponses = new WeakSet<Response>();

/**
 * Whether `response` is a file's bytes as {@link createFileResponse} serves them.
 *
 * @remarks
 * The dev request pipeline leaves such a response as it is: injecting the dev client runtimes into an HTML file
 * would change bytes its ETag names, and send in development a file the build never wrote.
 */
export function isFileResponse(response: Response): boolean {
	return fileResponses.has(response);
}

/**
 * Marks `response` as a file's exact bytes, as {@link createFileResponse} does.
 *
 * @remarks
 * A wrapper that copies a file response into a new one with other headers, such as `Vary`, marks the copy, or the
 * dev pipeline would inject into it.
 */
export function markFileResponse(response: Response): Response {
	fileResponses.add(response);
	return response;
}

/**
 * The response `serveDistFile` gives for the bytes of a file at `filePath`: its content type, cache headers and
 * ETag, `304` when `If-None-Match` matches, and no body for HEAD.
 *
 * @remarks
 * Development answers a Generated File with it, from the bytes the build would write, so both modes send the bytes
 * and headers of the written file.
 */
export function createFileResponse(
	request: Request,
	filePath: string,
	file: Buffer,
	options: { watchMode: boolean; contentType?: string; headers?: Record<string, string> },
): Response {
	const cacheHeaders = fileCacheHeaders(filePath, file, options.watchMode);
	const headers = new Headers({
		'Content-Type': options.contentType ?? ServerUtils.getContentType(filePath),
		...cacheHeaders,
		...options.headers,
	});
	return markFileResponse(
		matchesIfNoneMatch(request.headers.get('If-None-Match'), cacheHeaders.ETag)
			? new Response(null, { status: 304, headers })
			: new Response(request.method.toUpperCase() === 'HEAD' ? null : (file as unknown as BodyInit), { headers }),
	);
}

function getErrorCode(error: unknown): string | undefined {
	if (typeof error !== 'object' || error === null) return undefined;
	const maybeError = error as { code?: unknown; cause?: unknown };
	if (typeof maybeError.code === 'string') return maybeError.code;
	if (typeof maybeError.cause === 'object' && maybeError.cause !== null) {
		const causeCode = (maybeError.cause as { code?: unknown }).code;
		if (typeof causeCode === 'string') return causeCode;
	}
	return undefined;
}

function responseWithoutBody(response: Response): Response {
	return new Response(null, { status: response.status, statusText: response.statusText, headers: response.headers });
}

function fileCacheHeaders(
	filePath: string,
	file: Buffer,
	watchMode: boolean,
): Record<string, string> & { ETag: string } {
	const etag = `"${hashBrowserAssetBytes(file)}"`;
	const extension = path.extname(filePath).toLowerCase();
	if (extension === '.html') {
		return { 'Cache-Control': 'public, max-age=0, must-revalidate', ETag: etag };
	}

	if (watchMode) {
		return { 'Cache-Control': 'no-cache', ETag: etag };
	}

	if (isHashedBrowserAsset(filePath)) {
		return { 'Cache-Control': 'public, max-age=31536000, immutable', ETag: etag };
	}

	return { 'Cache-Control': 'public, max-age=0, must-revalidate', ETag: etag };
}

function acceptsGzip(acceptEncoding: string | null): boolean {
	const encodings = (acceptEncoding ?? '').split(',').map((value) => {
		const [encoding, ...parameters] = value.trim().toLowerCase().split(';');
		const quality = parameters
			.find((parameter) => parameter.trim().startsWith('q='))
			?.trim()
			.slice(2);
		return { encoding, quality };
	});
	const explicitGzip = encodings.find(({ encoding }) => encoding === 'gzip');
	const selectedEncoding = explicitGzip ?? encodings.find(({ encoding }) => encoding === '*');
	return (
		selectedEncoding !== undefined &&
		(selectedEncoding.quality === undefined || Number(selectedEncoding.quality) > 0)
	);
}

function matchesIfNoneMatch(ifNoneMatch: string | null, etag: string): boolean {
	if (!ifNoneMatch) return false;
	return ifNoneMatch.split(',').some((value) => {
		const candidate = value.trim();
		return candidate === '*' || candidate === etag || candidate === `W/${etag}`;
	});
}
