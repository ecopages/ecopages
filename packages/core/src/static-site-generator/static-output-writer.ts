import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import { appLogger } from '../global/app-logger.ts';
import type { PageMetadataProps, SitemapConfig } from '../types/contracts.ts';
import { joinBasePath } from '../utils/base-path.ts';
import { routePagePath, toPagePath } from '../utils/page-format.ts';
import { CLIENT_OUTPUT_DIR } from '../utils/resolve-entry-file.ts';
import { resolveSitemapFile } from '../utils/sitemap-file.ts';
import { areFileSegments } from '../router/server/segment-path-matcher.ts';
import { renderSitemap } from './sitemap.ts';

/** What names the `robots.txt` the app config declares in an output collision. */
const ROBOTS_TXT_SOURCE = 'the robotsTxt setting';

/** One file a static export writes: a Page's HTML, or a semantic error page's. */
export type StaticPageArtifact = {
	pathname: string;
	/** Whether the Page's route claims a literal extension, so it writes the file its path names. */
	claimsFileExtension?: boolean;
	outputFile?: string;
	/**
	 * What names the artifact in an output collision, such as its route file or `app.static()` path. Defaults to
	 * `pathname`.
	 *
	 * @remarks
	 * A Page or an explicit route always names its source, and its file may not replace a `public/` file. A built-in
	 * error page names none, so it keeps the file of a `public/404.html` it stands in for.
	 */
	source?: string;
	createContents: () => Promise<string | Buffer | null>;
	activeStaticPathnames?: Set<string>;
	onSuccessfulExport?: () => Promise<void>;
};

/**
 * Writes what a static export produces into the export directory, `dist/client/`: each Page's file, `robots.txt` and
 * the sitemap, and decides which exported Pages the sitemap lists.
 */
export class StaticOutputWriter {
	private readonly appConfig: EcoPagesAppConfig;
	/** The source that wrote each file of the current export: a route, or the `robots.txt` the app config declares. */
	private readonly writtenFiles = new Map<string, string>();

	constructor(appConfig: EcoPagesAppConfig) {
		this.appConfig = appConfig;
	}

	/** Forgets the files written so far, so an export that runs again on this writer starts from none. */
	beginExport(): void {
		this.writtenFiles.clear();
	}

	get exportDir(): string {
		return (
			this.appConfig.absolutePaths?.distDir ??
			path.join(this.appConfig.rootDir, this.appConfig.distDir, CLIENT_OUTPUT_DIR)
		);
	}

	/**
	 * Writes the robots.txt file declared by the app config.
	 *
	 * @remarks
	 * A disallowed path that starts with `/` is a Site Path, so it gets the Base Path; any other value is written as
	 * it is. Crawlers read only the robots.txt at the origin root, so one written under a Base Path takes effect only
	 * when the host serves it there.
	 */
	writeRobotsTxt(): void {
		let data = '';
		const preferences = this.appConfig.robotsTxt.preferences;
		const { basePath } = this.appConfig;

		for (const userAgent in preferences) {
			data += `user-agent: ${userAgent}\n`;
			for (const path of preferences[userAgent]) {
				data += `disallow: ${path.startsWith('/') && !path.startsWith('//') ? joinBasePath(basePath, path) : path}\n`;
			}
			data += '\n';
		}

		const output = path.join(this.exportDir, 'robots.txt');
		fileSystem.ensureDir(this.exportDir);
		fileSystem.write(output, data);
		this.writtenFiles.set(output, ROBOTS_TXT_SOURCE);
	}

	/**
	 * Writes the sitemap file, named by `sitemap.fileName`.
	 *
	 * @throws When a Page or an explicit route of this export already wrote that file, so the sitemap never replaces
	 * one of them silently.
	 */
	writeSitemap(locations: readonly string[], sitemap: SitemapConfig): void {
		const file = resolveSitemapFile(sitemap);
		const output = path.join(this.exportDir, file);
		const owner = this.writtenFiles.get(output);
		if (owner !== undefined) {
			throw new Error(`${owner} and the sitemap both write ${file}. Rename the route, or set sitemap.fileName.`);
		}
		fileSystem.ensureDir(this.exportDir);
		fileSystem.write(output, renderSitemap(locations));
	}

	/**
	 * Renders an artifact and writes it, unless its contents are `null`, then records its pathname as exported and
	 * runs `onSuccessfulExport`.
	 *
	 * @throws When another artifact of the same export already wrote the file, or a `public/` file or the `robots.txt`
	 * of the app config is there, so a route never silently replaces another route's output or a file the site
	 * ships.
	 */
	async writeArtifact(artifact: StaticPageArtifact): Promise<void> {
		const contents = await artifact.createContents();
		if (contents === null) {
			return;
		}

		this.writeOutput(
			artifact.pathname,
			contents,
			artifact.claimsFileExtension,
			artifact.outputFile,
			artifact.source ?? artifact.pathname,
			artifact.source !== undefined,
		);
		artifact.activeStaticPathnames?.add(artifact.pathname.replace(/(?<=.)\/+$/u, ''));
		await artifact.onSuccessfulExport?.();
	}

	/**
	 * The path a Page is addressed at ({@link routePagePath}), or the route itself when it claims a literal extension,
	 * as the file it writes is named.
	 */
	pageUrlPath(pathname: string, claimsFileExtension = false): string {
		return routePagePath(pathname, claimsFileExtension) ?? pathname;
	}

	/**
	 * Marks a successfully exported Page as sitemap-eligible when robots allow indexing.
	 *
	 * @remarks
	 * `pathname` is the path the Page is addressed at ({@link pageUrlPath}), which the sitemap lists as it is.
	 * Fail-closed: metadata resolution errors omit the URL. `robots.index === false`
	 * also omits it. Eligibility is decided during generation, not by reloading modules
	 * after the pages are written.
	 */
	async considerSitemapEligibility(input: {
		pathname: string;
		sitemapEligiblePathnames?: Set<string>;
		resolveMetadata: () => Promise<PageMetadataProps>;
	}): Promise<void> {
		if (!input.sitemapEligiblePathnames || !this.appConfig.sitemap?.enabled) {
			return;
		}

		try {
			const metadata = await input.resolveMetadata();
			if (metadata.robots?.index === false) {
				return;
			}
			input.sitemapEligiblePathnames.add(input.pathname);
		} catch (error) {
			appLogger.debug(
				`Sitemap eligibility skipped for ${input.pathname}; metadata resolution failed`,
				error instanceof Error ? (error.stack ?? error.message) : String(error),
			);
		}
	}

	/**
	 * @remarks
	 * A Page whose route claims a literal extension (`[slug].xml.tsx`) writes that file, and `outputFile`, a Site Path
	 * such as `/404.html`, names the file outright; every other Page writes the file of its path
	 * ({@link getOutputPath}).
	 */
	private writeOutput(
		routePath: string,
		contents: string | Buffer,
		claimsFileExtension = false,
		outputFile?: string,
		source = routePath,
		replacesNoPublicFile = false,
	): string {
		const outputPath = outputFile
			? path.join(this.exportDir, outputFile)
			: claimsFileExtension
				? path.join(this.exportDir, ...this.fileSegments(routePath))
				: this.getOutputPath(routePath);
		const file = path.relative(this.exportDir, outputPath);
		const owner = this.writtenFiles.get(outputPath);
		if (owner === ROBOTS_TXT_SOURCE) {
			throw new Error(`${owner} and ${source} both write ${file}. Rename the route.`);
		}
		if (owner !== undefined) {
			throw new Error(`${owner} and ${source} both write ${file}. Rename one of the routes.`);
		}
		const publicFile = replacesNoPublicFile ? this.publicFileOf(file) : undefined;
		if (publicFile !== undefined) {
			throw new Error(
				`${publicFile} and ${source} both write ${file}. Delete the public file, or rename the route.`,
			);
		}
		this.writtenFiles.set(outputPath, source);
		fileSystem.ensureDir(path.dirname(outputPath));
		fileSystem.write(outputPath, contents);
		return outputPath;
	}

	/** The file of the `public/` folder that the build copies to `file`, relative to the export directory, if any. */
	private publicFileOf(file: string): string | undefined {
		const publicDir = this.appConfig.absolutePaths?.publicDir;
		if (!publicDir) return undefined;
		const candidate = path.join(publicDir, file);
		return fileSystem.exists(candidate) && !fileSystem.isDirectory(candidate) ? candidate : undefined;
	}

	/**
	 * The names of the folders and file a Site Path writes, each percent-decoded as a static host decodes the request
	 * before it looks a file up, so `/blog/caf%C3%A9/` is `blog/café/index.html`.
	 *
	 * @remarks
	 * A Page listed with the Param `café` has the Site Path `/blog/caf%C3%A9/`, the sitemap lists it, and a request
	 * for it decodes to the Param it was built from and to the folder written here. Param values are percent-encoded
	 * into the path (`buildSegmentPath()`), so a decoded segment never holds a separator unless it was listed with one.
	 *
	 * @throws When a decoded segment is `.`, `..` or holds a slash or a backslash, which would write outside the
	 * Page's own folder.
	 */
	private fileSegments(sitePath: string): string[] {
		const segments = sitePath
			.split('/')
			.filter(Boolean)
			.map((segment) => {
				try {
					return decodeURIComponent(segment);
				} catch {
					return segment;
				}
			});
		if (!areFileSegments(segments)) {
			throw new Error(`Cannot write "${sitePath}": a segment is "." or "..", or holds a slash or a backslash.`);
		}
		return segments;
	}

	/**
	 * The file a Page writes, from its route alone: `index.html` for `/`, `<route>/index.html` for any other Page, and
	 * `<route>.html` for a semantic error page such as `/404`, whose path {@link toPagePath} keeps flat.
	 *
	 * @remarks
	 * The source file's name plays no part, so `[slug].tsx` and `[slug]/index.tsx` write the same file, and a rename
	 * cannot change what a static host serves. Explicit static routes follow the same rule.
	 */
	private getOutputPath(routePath: string): string {
		const pagePath = toPagePath(routePath);
		const segments = this.fileSegments(pagePath);
		if (pagePath.endsWith('/')) return path.join(this.exportDir, ...segments, 'index.html');
		const file = `${segments.pop()}.html`;
		return path.join(this.exportDir, ...segments, file);
	}
}
