import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import type {
	ComponentRenderInput,
	ComponentRenderResult,
	EcoComponent,
	HtmlTemplateProps,
	DocumentRenderOptions,
	IntegrationRendererRenderOptions,
	InternalIntegrationRendererRenderOptions,
	RouteRendererBody,
} from '../types/contracts.ts';
import { AssetFactory } from '../assets/asset-processing-service/asset.factory.ts';
import type { ProcessedAsset } from '../assets/asset-processing-service/index.ts';
import type { AssetDefinition } from '../assets/asset-processing-service/assets.types.ts';
import { hasServerTemplate } from '../build/server/server-modules-manifest.ts';
import { StringMarkupRenderer } from '../route-renderer/orchestration/string-markup-renderer.ts';
import type { IntegrationRendererOptions } from '../route-renderer/orchestration/integration-renderer.ts';
import { findElements, parseHtml } from '../html/html-source-parser.ts';
import { escapeHtmlAttribute } from '../utils/html-escaping.ts';
import { invariant } from '../utils/invariant.ts';
import { requireAppRuntime, requireBuildRuntime } from '../utils/app-runtime.ts';
import { listCssReferences } from '../assets/asset-processing-service/processors/stylesheet/css-scanner.ts';
import { getPrebuiltHtmlPageModuleScriptUrls } from './html-page-module-script-state.ts';
import { joinBasePath } from '../utils/base-path.ts';
import { reconcileHtmlPageDocument, type RenderedHtmlPageHead } from './html-page-document.ts';
import {
	getBuiltInHtmlShell,
	getCompiledHtmlTemplate,
	HTML_PAGES_INTEGRATION_NAME,
	warnHtmlTemplateRender,
} from './html-page-module.ts';
import {
	getHtmlAssetKey,
	type HtmlAssetDeclaration,
	type HtmlFileAssetKind,
	type HtmlPageTemplate,
	type HtmlTemplate,
	type HtmlTemplatePart,
} from './html-page-template.ts';

/**
 * Brackets the Page markup so it can be wrapped in a `<body>` when the shell
 * renders none, as JSX shells that leave `<body>` to Layouts do.
 */
const BODY_START_MARKER = '<!--eco:html-page-body-->';
const BODY_END_MARKER = '<!--/eco:html-page-body-->';

type HtmlFileAssetDeclaration = Extract<HtmlAssetDeclaration, { kind: HtmlFileAssetKind }>;
type HtmlPreloadDeclaration = Extract<HtmlAssetDeclaration, { kind: 'preload' }>;

/** A processed stylesheet or script, with the HTML file that declares it. */
type DeclaredFileAsset = { file: string; asset: HtmlFileAssetDeclaration };

/** Emitted URLs of one {@link HtmlPageRenderer.emitAssets} call, keyed by kind and file. */
type EmittedUrls = Map<string, Promise<string>>;

const FILE_ASSET_LABELS: Record<HtmlFileAssetKind, { name: string; preload: string }> = {
	stylesheet: { name: 'a stylesheet', preload: '<link rel="preload" as="style">' },
	'module-script': { name: 'a module script', preload: '<link rel="modulepreload">' },
	'classic-script': { name: 'a classic script', preload: '<link rel="preload" as="script">' },
};

function declaredFileAssets(template: HtmlTemplate | undefined): DeclaredFileAsset[] {
	if (!template) return [];
	const { file } = template;
	return template.assets.flatMap((asset) =>
		asset.kind === 'inline-style' || asset.kind === 'preload' ? [] : [{ file, asset }],
	);
}

function spliceUrl(asset: HtmlFileAssetDeclaration | HtmlPreloadDeclaration, url: string): string {
	return `${asset.tag.slice(0, asset.urlStart)}"${escapeHtmlAttribute(url)}"${asset.tag.slice(asset.urlEnd)}`;
}

/**
 * @remarks
 * Processed CSS can contain `</style`, as when a Processor inlines an `@import`d file, and the browser would
 * close the element there. `<\/style` reads as the same characters in CSS.
 */
function escapeStyleContent(css: string): string {
	return css.replace(/<(\/style)/gi, '<\\$1');
}

/**
 * Renders HTML Pages and the `html.html` Html shell.
 *
 * @remarks
 * Processed asset tags are emitted where the author wrote them, so they bypass
 * the head and body dependency slots. A local file declared by both the shell
 * and the Page is emitted once, by the shell; within one file, the first
 * declaration wins. Page head tags and root attributes are applied to the
 * finalized document by {@link reconcileHtmlPageDocument}.
 *
 * Without HMR, module scripts come from one build of every HTML Page's and the
 * shell's module scripts; with HMR they go to the HMR manager, which serves each
 * source module at one URL. Outside a sealed start, building them and the checks that
 * parse source go through the build runtime (`BuildRuntime.htmlPages`); a sealed start
 * reads the URLs and outputs the build recorded.
 */
export class HtmlPageRenderer extends StringMarkupRenderer {
	name = HTML_PAGES_INTEGRATION_NAME;
	private readonly renderedHeads = new WeakMap<object, RenderedHtmlPageHead>();

	constructor(options: IntegrationRendererOptions) {
		super(options);
		this.integrationHooks = {
			...this.integrationHooks,
			finalizeDocument: (body, renderOptions) => this.finalizeHtmlPageDocument(body, renderOptions),
		};
	}

	/**
	 * Loads the app's Html template when it exists ({@link hasServerTemplate}), or the built-in shell when the app
	 * has none.
	 */
	protected override async getHtmlTemplate(): Promise<EcoComponent<HtmlTemplateProps>> {
		const htmlTemplatePath = this.appConfig.absolutePaths.htmlTemplatePath;
		if (htmlTemplatePath && hasServerTemplate(this.appConfig, htmlTemplatePath)) {
			return super.getHtmlTemplate();
		}
		return getBuiltInHtmlShell() as EcoComponent<HtmlTemplateProps>;
	}

	/**
	 * Renders the `html.html` shell, including when a Page owned by another
	 * Integration delegates its Html shell here.
	 */
	override async renderComponent(input: ComponentRenderInput): Promise<ComponentRenderResult> {
		const template = getCompiledHtmlTemplate(input.component);
		if (template?.kind !== 'shell') {
			return super.renderComponent(input);
		}

		return this.renderStringComponentWithQueuedForeignSubtrees(input, async (props) =>
			this.joinParts(
				template,
				template.parts,
				await this.emitAssets(template, declaredFileAssets(template)),
				new Set(),
				String(props.children ?? ''),
			),
		);
	}

	/**
	 * @remarks
	 * Route renders reconcile the Page head after core contributions are in the document.
	 * A direct call reconciles here, so the Page head is never dropped.
	 */
	override async render(options: IntegrationRendererRenderOptions): Promise<RouteRendererBody> {
		return this.finalizeHtmlPageDocument(await super.render(options), options);
	}

	/**
	 * @remarks
	 * The fragment of a partial is the body of the file: an HTML Page has no component core could render, and its
	 * head belongs to a document. The stylesheets and scripts of the whole file go to the partial's asset manifest
	 * ({@link HtmlPageRenderer.resolveRouteDependencies}), so the body leaves their tags out. A preload hint stays.
	 */
	override async renderRouteBody(options: InternalIntegrationRendererRenderOptions): Promise<RouteRendererBody> {
		if (!options.partial) return super.render(options);
		const page = this.getCompiledPage(options);
		const urls: EmittedUrls = new Map();
		const targets = declaredFileAssets(page);
		const tags = await Promise.all(
			page.assets.map(async (asset) =>
				asset.kind === 'preload' ? this.emitPreload(page, asset, targets, urls) : '',
			),
		);
		return this.joinParts(page, page.body, tags, new Set());
	}

	/**
	 * @remarks
	 * A document gets the assets of an HTML Page from the tags in its markup. A partial delivers them as
	 * Dependencies, as any other view does.
	 */
	override async resolveRouteDependencies(
		input: Parameters<StringMarkupRenderer['resolveRouteDependencies']>[0],
	): Promise<{ resolvedDependencies: ProcessedAsset[] }> {
		const resolved = await super.resolveRouteDependencies(input);
		if (!input.partial) return resolved;
		const pages = input.components.flatMap((component) => getCompiledHtmlTemplate(component) ?? []);
		const pageAssets = await Promise.all(pages.map((page) => this.listAssets(page)));
		return { resolvedDependencies: [...resolved.resolvedDependencies, ...pageAssets.flat()] };
	}

	/** The stylesheets and scripts of `template` as assets, with the attributes of their tags, in document order. */
	private listAssets(template: HtmlTemplate): Promise<ProcessedAsset[]> {
		const urls: EmittedUrls = new Map();
		return Promise.all(
			template.assets.flatMap((asset) =>
				asset.kind === 'preload' ? [] : [this.toProcessedAsset(template.file, asset, urls)],
			),
		);
	}

	private async toProcessedAsset(
		file: string,
		asset: Exclude<HtmlAssetDeclaration, HtmlPreloadDeclaration>,
		urls: EmittedUrls,
	): Promise<ProcessedAsset> {
		const [element] = findElements(parseHtml(asset.tag), () => true);
		const attributes = Object.fromEntries(
			element!.attributes.flatMap(({ name, value }) =>
				name === 'src' || name === 'href' ? [] : [[name, value]],
			),
		);
		if (asset.kind === 'inline-style') {
			const content = await this.processInlineStyle(file, asset);
			return { kind: 'stylesheet', inline: true, content, attributes };
		}
		const kind = asset.kind === 'stylesheet' ? 'stylesheet' : 'script';
		return { kind, srcUrl: await this.fileUrl({ file, asset }, urls), attributes };
	}

	/**
	 * Renders the Page body and retains its head until core document contributions have been applied.
	 */
	protected override async renderRouteDocument(
		options: IntegrationRendererRenderOptions,
	): Promise<RouteRendererBody> {
		const rendered = await this.renderHtmlPage(options as DocumentRenderOptions);
		this.renderedHeads.set(options, rendered.head);
		return rendered.html;
	}

	private async finalizeHtmlPageDocument<C>(
		body: RouteRendererBody,
		options: IntegrationRendererRenderOptions<C>,
	): Promise<RouteRendererBody> {
		const head = this.renderedHeads.get(options);
		if (!head) return body;

		const html = typeof body === 'string' ? body : await new Response(body as BodyInit).text();
		return reconcileHtmlPageDocument(html, head);
	}

	private getCompiledPage(options: InternalIntegrationRendererRenderOptions): HtmlPageTemplate {
		const page = getCompiledHtmlTemplate(options.Page);
		invariant(page?.kind === 'page', `${this.name} renderer expected an HTML Page for ${options.file}.`);
		return page;
	}

	private async renderHtmlPage(
		options: DocumentRenderOptions,
	): Promise<{ html: string; head: RenderedHtmlPageHead }> {
		const page = this.getCompiledPage(options);

		const template = getCompiledHtmlTemplate(options.HtmlTemplate);
		const shell = template?.kind === 'shell' ? template : undefined;
		const emitted = new Set(shell?.assets.flatMap((asset) => getHtmlAssetKey(asset) ?? []) ?? []);
		const tags = await this.emitAssets(page, [...declaredFileAssets(shell), ...declaredFileAssets(page)], emitted);
		const head = page.head.map(({ parts, key, charset }) => ({
			html: this.joinParts(page, parts, tags, emitted),
			key,
			charset,
		}));
		const body = `${BODY_START_MARKER}${this.joinParts(page, page.body, tags, emitted)}${BODY_END_MARKER}`;
		const Body = Object.assign(() => body, { config: options.Page.config }) as EcoComponent;

		const html = await this.renderPageWithDocumentShell({
			page: { component: Body, props: {} },
			htmlTemplate: options.HtmlTemplate,
			metadata: options.metadata,
			pageProps: options.pageProps ?? {},
			foreignChildRoots: options.pageDependencyComponents,
		});
		const hasBody = findElements(parseHtml(html), (element) => element.tagName === 'body').length > 0;

		return {
			html: html
				.replace(BODY_START_MARKER, hasBody ? '' : '<body>')
				.replace(BODY_END_MARKER, hasBody ? '' : '</body>'),
			head: {
				file: page.file,
				nodes: head,
				htmlAttributes: page.htmlAttributes,
				bodyAttributes: page.bodyAttributes,
			},
		};
	}

	/**
	 * Joins template parts, skipping file assets whose key is already in `emitted`
	 * and adding the key of each asset it emits.
	 */
	private joinParts(
		template: HtmlTemplate,
		parts: readonly HtmlTemplatePart[],
		tags: readonly string[],
		emitted: Set<string>,
		children = '',
	): string {
		let html = '';
		for (const part of parts) {
			if (typeof part === 'string') {
				html += part;
			} else if ('slot' in part) {
				html += children;
			} else {
				const key = getHtmlAssetKey(template.assets[part.asset]!);
				if (key) {
					if (emitted.has(key)) continue;
					emitted.add(key);
				}
				html += tags[part.asset];
			}
		}
		return html;
	}

	/**
	 * Emits the tag of each asset, except assets whose key is in `skip`, which get an empty string.
	 * A preload hint takes the URL of the first of `targets` with its file and the kind it preloads.
	 */
	private emitAssets(
		template: HtmlTemplate,
		targets: readonly DeclaredFileAsset[],
		skip?: ReadonlySet<string>,
	): Promise<string[]> {
		const urls: EmittedUrls = new Map();
		return Promise.all(
			template.assets.map(async (asset) =>
				skip?.has(getHtmlAssetKey(asset) ?? '') ? '' : this.emitAsset(template, asset, targets, urls),
			),
		);
	}

	private async emitAsset(
		template: HtmlTemplate,
		asset: HtmlAssetDeclaration,
		targets: readonly DeclaredFileAsset[],
		urls: EmittedUrls,
	): Promise<string> {
		const { file } = template;
		if (asset.kind === 'inline-style') {
			const content = await this.processInlineStyle(file, asset);
			return `${asset.tag.slice(0, asset.contentStart)}${content}${asset.tag.slice(asset.contentEnd)}`;
		}

		if (asset.kind === 'preload') {
			return this.emitPreload(template, asset, targets, urls);
		}

		return spliceUrl(asset, await this.fileUrl({ file, asset }, urls));
	}

	/** The processed content of an inline `<style>`, safe to write between its tags. */
	private async processInlineStyle(
		file: string,
		asset: Extract<HtmlAssetDeclaration, { kind: 'inline-style' }>,
	): Promise<string> {
		const processed = await this.processAsset(
			AssetFactory.createInlineContentStylesheet({
				content: asset.content,
				processingOrigin: `${file}.css`,
				...(asset.originKey === undefined ? {} : { processingOriginKey: asset.originKey }),
			}),
		);
		invariant(
			processed?.content !== undefined,
			`${file}: could not process an inline <style>; the asset pipeline logged the cause.`,
		);
		for (const url of listCssReferences(processed.content).references) {
			warnHtmlTemplateRender(
				this.appConfig,
				file,
				`style-url:${url}`,
				() =>
					`${file}: url(${url}) in a processed <style> is left as written, so the browser resolves it against the route URL. Move the file to the public directory and use a root-relative URL.`,
			);
		}
		return escapeStyleContent(processed.content);
	}

	private async emitPreload(
		template: HtmlTemplate,
		asset: HtmlPreloadDeclaration,
		targets: readonly DeclaredFileAsset[],
		urls: EmittedUrls,
	): Promise<string> {
		const target = targets.find(
			(candidate) => candidate.asset.filepath === asset.filepath && candidate.asset.kind === asset.preloads,
		);
		if (target) {
			if (asset.integrity) {
				throw new Error(
					`[ecopages] ${template.file}: the preload for "${asset.reference}" has an integrity attribute, but core points it at the processed file, so the digest would no longer match. Remove the attribute.`,
				);
			}
			return spliceUrl(asset, await this.fileUrl(target, urls));
		}
		warnHtmlTemplateRender(this.appConfig, template.file, `preload:${asset.reference}`, () =>
			this.describeUnmatchedPreload(template, asset, targets),
		);
		return asset.tag;
	}

	/**
	 * @remarks
	 * Looks for other HTML files that load the file only for a preload of a stylesheet or script,
	 * because that compiles every HTML file; {@link warnHtmlTemplateRender} calls this at most once
	 * per revision of the file, and only in development, which has a build runtime.
	 */
	private describeUnmatchedPreload(
		template: HtmlTemplate,
		asset: HtmlPreloadDeclaration,
		targets: readonly DeclaredFileAsset[],
	): string {
		const subject = `${template.file}: the preload for "${asset.reference}"`;
		const sameFile = targets.find((candidate) => candidate.asset.filepath === asset.filepath);
		if (sameFile) {
			const { name, preload } = FILE_ASSET_LABELS[sameFile.asset.kind];
			return `${subject} names ${name}, so it is left as written. Use ${preload} to preload ${name}.`;
		}
		const loaders = asset.preloads
			? requireBuildRuntime(this.appConfig).htmlPages.findHtmlFilesLoading(asset.filepath, template.file)
			: [];
		if (loaders.length > 0) {
			const names = loaders.map((loader) => path.relative(this.appConfig.rootDir, loader)).join(', ');
			return template.kind === 'shell'
				? `${subject} names a file only ${names} loads, so it is left as written. A preload in the shell can name only a file the shell loads; move it to the Pages that load the file.`
				: `${subject} names a file only ${names} loads, so it is left as written. Load the file on this Page too, or remove the preload.`;
		}
		const owner = template.kind === 'shell' ? 'the shell' : 'this Page or its shell';
		return `${subject} names no stylesheet or script ${owner} processes, so it is left as written and the browser resolves it against the route URL. Preload a processed file, or move the file to the public directory and use a root-relative URL.`;
	}

	private fileUrl({ file, asset }: DeclaredFileAsset, urls: EmittedUrls): Promise<string> {
		const key = `${asset.kind}:${asset.filepath}`;
		let url = urls.get(key);
		if (!url) {
			url = this.emitFileUrl(file, asset);
			urls.set(key, url);
		}
		return url;
	}

	/**
	 * @remarks
	 * A sealed start reads no source: it finds every output by the key the build compiled into the Page, and trusts
	 * the build to have checked the file. A classic script was checked when the build compiled the HTML file
	 * (`loadHtmlPageModule`).
	 */
	private async emitFileUrl(file: string, asset: HtmlFileAssetDeclaration): Promise<string> {
		const sealed = requireAppRuntime(this.appConfig).processedAssets.isSealed;
		if (!sealed && !fileSystem.exists(asset.filepath)) {
			throw new Error(`[ecopages] ${file}: "${asset.reference}" does not exist (${asset.filepath}).`);
		}

		if (asset.kind === 'module-script') {
			const hmr = requireAppRuntime(this.appConfig).build?.hmr?.isEnabled() === true;
			if (!hmr && asset.key !== undefined) {
				const urls = sealed
					? await getPrebuiltHtmlPageModuleScriptUrls(this.appConfig)
					: await requireBuildRuntime(this.appConfig).htmlPages.moduleScriptUrls();
				const url = urls.get(asset.key);
				if (url !== undefined) return joinBasePath(this.appConfig.basePath, url);
			}
			invariant(!sealed, `${file}: "${asset.reference}" has no output in the HTML Page module script build.`);
			requireBuildRuntime(this.appConfig).htmlPages.assertNoStylesheetImport(
				file,
				asset.reference,
				asset.filepath,
			);
			invariant(hmr, `${file}: "${asset.reference}" has no output in the HTML Page module script build.`);
		}

		const source = { filepath: asset.filepath, ...(asset.key === undefined ? {} : { sourceKey: asset.key }) };
		const processed = await this.processAsset(
			asset.kind === 'stylesheet'
				? AssetFactory.createFileStylesheet(source)
				: AssetFactory.createFileScript({
						...source,
						...(asset.kind === 'classic-script' ? { classic: true } : {}),
					}),
		);
		invariant(
			processed?.srcUrl !== undefined,
			`${file}: could not process "${asset.reference}"; the asset pipeline logged the cause.`,
		);
		return processed.srcUrl;
	}

	private async processAsset(definition: AssetDefinition) {
		const [processed] = await this.assetResolver.processDependencies(
			[definition],
			this.getAssetProcessingIntegration(),
		);
		return processed;
	}
}
