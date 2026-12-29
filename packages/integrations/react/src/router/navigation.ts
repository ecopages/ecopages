/**
 * Navigation utilities for fetching and parsing page content.
 * @module
 */

import { getEcoDocumentOwner } from '@ecopages/core/client';
import type { EcoComponentConfig } from '@ecopages/core';
import { getPageState } from '../hydration/browser/page-runtime.ts';
import { parseEcoPageData } from '../hydration/serialize-page-data-script.ts';
import type { ComponentType } from 'react';
import { adaptPageModule } from './page-module-adapter.ts';

const ROUTER_PROPS_SCRIPT_ID = '__ECO_PAGE_DATA__';

type PageProps = Record<string, unknown>;
type NavigablePageComponent = ComponentType<PageProps> & { config?: EcoComponentConfig };

export type PageState = {
	Component: NavigablePageComponent;
	props: PageProps;
	/** The props each layout tier renders with, resolved on the server; when present, no layout factory runs in the browser. */
	tierProps?: readonly PageProps[];
};

/**
 * Fully resolved page module ready for SPA commit.
 *
 * @remarks
 * `config` is carried explicitly so layout composition does not depend on
 * mutating the imported module namespace. `Component` may be a thin wrapper
 * that exposes the resolved config for {@link PageContent}.
 */
export type LoadedPageModule = {
	Component: NavigablePageComponent;
	config?: EcoComponentConfig;
	props: PageProps;
	/** Server-resolved layout tier props of the document; absent when it carries none. */
	tierProps?: readonly PageProps[];
	doc: Document;
	finalPath: string;
	moduleUrl: string;
};

export type FetchedPageDocument = {
	doc: Document;
	finalPath: string;
	html: string;
};

function parsePageDataPayload(doc: Document): unknown {
	const propsScript = doc.getElementById(ROUTER_PROPS_SCRIPT_ID);
	if (!propsScript?.textContent) {
		return undefined;
	}

	try {
		return JSON.parse(propsScript.textContent) as unknown;
	} catch (error) {
		console.error('[EcoRouter] Failed to parse props:', error);
		return undefined;
	}
}

/**
 * Extracts Page props from the Browser Runtime or a fetched document.
 *
 * @remarks
 * For the current document, returns props set by the hydration script.
 * For fetched documents, parses `#__ECO_PAGE_DATA__` directly.
 */
export function extractProps(doc: Document): PageProps {
	const page = doc === document ? getPageState() : undefined;
	if (page) return page.props;

	return parseEcoPageData(parsePageDataPayload(doc))?.props ?? {};
}

/**
 * Extracts the server-resolved layout tier props the same way {@link extractProps} reads props.
 *
 * @remarks
 * `undefined` means the document carries none, so layouts render through their props factories.
 */
export function extractTierProps(doc: Document): readonly PageProps[] | undefined {
	const page = doc === document ? getPageState() : undefined;
	if (page) return page.tiers;

	return parseEcoPageData(parsePageDataPayload(doc))?.tiers;
}

function isReactRouteDocument(doc: Document): boolean {
	return getEcoDocumentOwner(doc) === 'react-router';
}

/**
 * Extracts the browser-importable page module URL from a document.
 *
 * @remarks
 * Discovery order:
 * 1. `#__ECO_PAGE_DATA__` envelope (`schemaVersion` + `moduleUrl`)
 * 2. The Page module in the Browser Runtime on the current document
 *
 * The bootstrap tag is the same module on every Page, so it never names the Page. Documents without an explicit
 * module source return `null`.
 */
export function extractComponentUrl(doc: Document): string | null {
	const manifestUrl = parseEcoPageData(parsePageDataPayload(doc))?.moduleUrl;
	if (manifestUrl) {
		return manifestUrl;
	}

	return doc === document ? getPageState()?.module || null : null;
}

/**
 * Loads the page module for a fetched or current document.
 *
 * @remarks
 * The router extracts the page module URL from the document page-data payload or the
 * runtime page marker. The dev server names the Page by the URL the modules that import it name, so the document of
 * a reload after an edit and the running page share one instance of an unchanged module and one new instance of a
 * changed one.
 */
export async function loadPageModuleFromDocument(doc: Document, finalPath: string): Promise<LoadedPageModule | null> {
	const props = extractProps(doc);
	const tierProps = extractTierProps(doc);
	const componentUrl = extractComponentUrl(doc);

	if (!componentUrl) {
		if (isReactRouteDocument(doc)) {
			console.error('[EcoRouter] Could not find component URL');
		}
		return null;
	}

	const module = (await import(/* @vite-ignore */ componentUrl)) as unknown;
	const adapted = adaptPageModule(module);
	if (!adapted) {
		console.error('[EcoRouter] No component found in module');
		return null;
	}

	return {
		Component: adapted.Component,
		config: adapted.config,
		props,
		...(tierProps && { tierProps }),
		doc,
		finalPath,
		moduleUrl: componentUrl,
	};
}
