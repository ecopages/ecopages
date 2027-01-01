import { PARTIAL_ASSETS_ATTRIBUTE, PARTIAL_DEPENDENCIES_ATTRIBUTE, type PartialData } from '../types/partial.ts';
import type { AssetPosition, ProcessedAsset, ScriptAsset } from '../assets/asset-processing-service/assets.types.ts';
import type { PagePackageResult } from '../types/contracts.ts';
import { escapeHtmlAttribute } from '../utils/html-escaping.ts';
import { parseHtml, walkElements } from './html-source-parser.ts';
import { HtmlRewriter, rewriteFirstElement, rewriteLeadingElement } from './html-rewriter.ts';
import { hasSingleRootElement } from './single-root-element.ts';
import { buildProcessedAssetDedupeKey, dedupeProcessedAssets } from '../assets/processed-asset-dedupe.ts';

export type HtmlDocumentContributionPlacement = 'head-prepend' | 'head-append' | 'body-prepend' | 'body-append';

export type HtmlDocumentContribution = {
	placement: HtmlDocumentContributionPlacement;
	html: string;
};

export type PageAssetInjection = {
	pagePackage?: PagePackageResult;
	contributions?: HtmlDocumentContribution[];
	/** Set when content follows that this HTML does not hold, so every asset an attribute requires is injected. */
	hasLateContent?: boolean;
	/** The CSP nonce of the request, set on every tag written for the assets. */
	nonce?: string;
};

/**
 * Rewrites rendered HTML with processed assets and per-render document contributions.
 *
 * @remarks
 * Asset deduplication currently comes from the higher Build layer; #556 tracks moving this generic
 * operation to a lower shared utility.
 */
export class HtmlTransformerService {
	private formatAttributes(attrs?: Record<string, string>): string {
		return Object.entries(attrs ?? {})
			.map(([key, value]) => ` ${key}="${escapeHtmlAttribute(value)}"`)
			.join('');
	}

	private generateScriptTag(dep: ProcessedAsset & { kind: 'script' }, nonce: string | undefined): string {
		const attributes = this.formatAttributes(withNonce(dep.attributes, nonce));
		return dep.inline
			? `<script${attributes}>${dep.content}</script>`
			: `<script src="${escapeHtmlAttribute(String(dep.srcUrl))}"${attributes}></script>`;
	}

	private generateStylesheetTag(dep: ProcessedAsset, nonce: string | undefined): string {
		const { rel = 'stylesheet', ...rest } = withNonce(dep.attributes, nonce) ?? {};
		const attributes = this.formatAttributes(rest);
		return dep.inline
			? `<style${attributes}>${dep.content}</style>`
			: `<link rel="${escapeHtmlAttribute(rel)}" href="${escapeHtmlAttribute(String(dep.srcUrl))}"${attributes}>`;
	}

	/** `modulepreload` links for each preloaded module that stays out of the document, then the chunks it imports. */
	private buildPreloadTags(dependencies: ProcessedAsset[], nonce: string | undefined): string {
		const urls = new Set<string>();
		for (const dep of dependencies) {
			if (dep.kind !== 'script' || !dep.excludeFromHtml || !dep.preload || !dep.srcUrl) continue;
			urls.add(dep.srcUrl);
			for (const imported of dep.preloadImports ?? []) urls.add(imported);
		}
		return [...urls]
			.map((href) => `<link${this.formatAttributes(withNonce({ rel: 'modulepreload', href }, nonce))}>`)
			.join('');
	}

	private buildDependencyTags(dependencies: ProcessedAsset[], nonce: string | undefined): string {
		return dependencies
			.map((dep) =>
				dep.kind === 'script'
					? this.generateScriptTag(dep as ScriptAsset, nonce)
					: this.generateStylesheetTag(dep, nonce),
			)
			.join('');
	}

	private joinContributions(contributions: HtmlDocumentContribution[], placement: HtmlDocumentContributionPlacement) {
		return contributions
			.filter((item) => item.placement === placement)
			.map((item) => item.html)
			.join('');
	}

	/**
	 * Sets attributes on the first `<html>` start tag.
	 */
	applyAttributesToHtmlElement(html: string, attributes: Record<string, string>): string {
		const entries = stampableEntries(attributes);
		if (entries.length === 0) return html;
		return rewriteFirstElement(
			html,
			(element) => element.tagName === 'html',
			(element) => {
				for (const [name, value] of entries) element.setAttribute(name, value);
			},
		);
	}

	/**
	 * Injects page assets and document contributions into rendered HTML.
	 */
	transform(html: string, input: PageAssetInjection = {}): string {
		const dependencies = input.pagePackage ? this.resolvePagePackageHtmlDependencies(input.pagePackage) : [];
		const preloadDependencies =
			input.pagePackage?.assets.filter((asset) => asset.excludeFromHtml && asset.preload) ?? [];
		const matches = input.hasLateContent
			? () => true
			: matchDocumentRequirements(html, [...dependencies, ...preloadDependencies]);
		return this.createRewriter(
			input.contributions ?? [],
			dependencies.filter(matches),
			preloadDependencies.filter(matches),
			input.nonce,
		).transform(html);
	}

	/** Packages fragment dependencies as inert markup, preserving script and stylesheet attributes. */
	buildPartialData(html: string, assets: ProcessedAsset[], nonce: string | undefined): PartialData {
		const matches = matchDocumentRequirements(html, assets);
		const selected = dedupeProcessedAssets(assets)
			.filter((asset) => !asset.excludeFromHtml && (asset.inline || asset.srcUrl !== undefined))
			.filter(matches);
		const { head, body } = this.groupDependenciesByPosition(selected);
		const urls = (kind: ProcessedAsset['kind']) => [
			...new Set(
				[...head, ...body].flatMap((asset) =>
					asset.kind === kind && !asset.inline && asset.srcUrl ? [asset.srcUrl] : [],
				),
			),
		];
		const metadata =
			selected.length === 0
				? ''
				: `<template ${PARTIAL_DEPENDENCIES_ATTRIBUTE}>${this.buildDependencyTags([...head, ...body], nonce)}</template>`;
		return { html: `${metadata}${html}`, assets: { styles: urls('stylesheet'), scripts: urls('script') } };
	}

	/** Adds the public asset manifest to the HTML form of a partial response. */
	formatPartialHtml({ html, assets }: PartialData): string {
		const metadata = `<template ${PARTIAL_DEPENDENCIES_ATTRIBUTE}>`;
		if (!html.startsWith(metadata)) return html;
		const manifest = escapeHtmlAttribute(JSON.stringify(assets));
		return `<template ${PARTIAL_ASSETS_ATTRIBUTE}="${manifest}">${html.slice(metadata.length)}`;
	}

	/**
	 * @remarks
	 * Each slot is inserted as one joined string, so contributions and assets keep
	 * their array order even though repeated `prepend` calls insert in reverse.
	 * Documents without a `<head>` or `<body>` element, or whose element never
	 * closes, skip the matching head or body injections (lol-html semantics).
	 */
	private createRewriter(
		contributions: HtmlDocumentContribution[],
		dependencies: ProcessedAsset[],
		preloadDependencies: ProcessedAsset[],
		nonce: string | undefined,
	) {
		const { head, body } = this.groupDependenciesByPosition(dependencies);
		const preloads = this.buildPreloadTags(preloadDependencies, nonce);
		const slots = {
			head: {
				prepend: this.joinContributions(contributions, 'head-prepend'),
				append: `${preloads}${this.buildDependencyTags(head, nonce)}${this.joinContributions(contributions, 'head-append')}`,
			},
			body: {
				prepend: this.joinContributions(contributions, 'body-prepend'),
				append: `${this.buildDependencyTags(body, nonce)}${this.joinContributions(contributions, 'body-append')}`,
			},
		};

		const rewriter = new HtmlRewriter();
		for (const [tagName, slot] of Object.entries(slots)) {
			if (!slot.prepend && !slot.append) continue;
			rewriter.on(tagName, {
				element(element) {
					if (slot.prepend) element.prepend(slot.prepend, { html: true });
					if (slot.append) element.append(slot.append, { html: true });
				},
			});
		}
		return rewriter;
	}

	/**
	 * Splits processed assets into head and body injection groups.
	 */
	private groupDependenciesByPosition(dependencies: ProcessedAsset[]) {
		return dependencies.reduce(
			(acc, dep) => {
				if (dep.kind === 'script') {
					if (dep.excludeFromHtml) return acc;
					const position = dep.position || 'body';
					acc[position].push(dep);
				} else if (dep.kind === 'stylesheet') {
					acc.head.push(dep);
				}
				return acc;
			},
			{ head: [], body: [] } as Record<AssetPosition, ProcessedAsset[]>,
		);
	}

	/**
	 * The HTML Assets of a page in document order: those of its Dependencies, then the entries of its Page Browser Graph.
	 *
	 * @remarks
	 * `htmlAssets` holds the entries too, so an entry is one of the Dependencies as well when it is there twice. A script
	 * of both keeps its first place, since module scripts run in document order: the setup of React Refresh, which a Page
	 * and its islands share, has to run before the bootstrap of the islands loads React DOM. Every other entry takes the
	 * place the graph gives it: a stylesheet stays among those of the page, so its rules win over the global ones before
	 * it, and a script of the page stays after the stylesheets it can read.
	 */
	private resolvePagePackageHtmlDependencies(pagePackage: PagePackageResult): ProcessedAsset[] {
		if (!pagePackage.pageBrowserGraph) {
			return pagePackage.htmlAssets;
		}

		const chunkKeys = new Set(
			pagePackage.pageBrowserGraph.chunkAssets.map((asset) => buildProcessedAssetDedupeKey(asset)),
		);
		const { entryAssets } = pagePackage.pageBrowserGraph;
		const entryKeys = new Set(entryAssets.map((asset) => buildProcessedAssetDedupeKey(asset)));
		const seen = new Set<string>();
		const sharedScriptKeys = new Set<string>();
		for (const asset of pagePackage.htmlAssets) {
			const key = buildProcessedAssetDedupeKey(asset);
			if (asset.kind === 'script' && seen.has(key)) sharedScriptKeys.add(key);
			seen.add(key);
		}
		const dependencies = pagePackage.htmlAssets.filter((asset) => {
			const key = buildProcessedAssetDedupeKey(asset);
			return !entryKeys.has(key) || sharedScriptKeys.has(key);
		});
		return dedupeProcessedAssets([...dependencies, ...entryAssets]).filter(
			(asset) => !chunkKeys.has(buildProcessedAssetDedupeKey(asset)),
		);
	}
}

function withNonce(
	attributes: Record<string, string> | undefined,
	nonce: string | undefined,
): Record<string, string> | undefined {
	return nonce === undefined ? attributes : { ...attributes, nonce };
}

/**
 * Sets attributes on the root element of a render.
 *
 * @remarks
 * `html` without a single root element ({@link hasSingleRootElement}) is returned as it is, and so is a lone Foreign
 * Subtree token, which is no element yet.
 */
export function applyAttributesToRootElement(html: string, attributes: Record<string, string>): string {
	const entries = stampableEntries(attributes);
	if (entries.length === 0 || !hasSingleRootElement(html)) return html;
	return rewriteLeadingElement(html, (element) => {
		for (const [name, value] of entries) element.setAttribute(name, value);
	});
}

/**
 * The attributes to stamp.
 *
 * @remarks
 * Entries with an empty name are skipped. An empty value is kept and rendered as
 * `name=""`, so presence markers such as `data-eco-island` survive. An attribute
 * the element already has is replaced rather than duplicated.
 */
function stampableEntries(attributes: Record<string, string>): Array<[string, string]> {
	return Object.entries(attributes).filter(([name]) => name.length > 0);
}

/** @remarks The text check avoids parsing documents that cannot contain any required attribute. */
function matchDocumentRequirements(html: string, assets: ProcessedAsset[]): (asset: ProcessedAsset) => boolean {
	const required = new Set(assets.flatMap((asset) => asset.requiredElementAttribute?.toLowerCase() ?? []));
	const present = new Map<string, Set<string>>();
	if (required.size > 0) {
		const source = html.toLowerCase();
		if ([...required].some((attribute) => source.includes(attribute))) {
			walkElements(parseHtml(html), (element) => {
				for (const { name, value } of element.attributes) {
					if (required.has(name)) present.set(name, (present.get(name) ?? new Set()).add(value));
				}
			});
		}
	}
	return ({ requiredElementAttribute, requiredElementNamesUrl, srcUrl }) => {
		if (requiredElementAttribute === undefined) return true;
		const values = present.get(requiredElementAttribute.toLowerCase());
		if (values === undefined) return false;
		return !requiredElementNamesUrl || (srcUrl !== undefined && values.has(srcUrl));
	};
}
