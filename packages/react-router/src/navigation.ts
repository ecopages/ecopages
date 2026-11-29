/**
 * Navigation utilities for fetching and parsing page content.
 * @module
 */

/// <reference types="@ecopages/core/declarations" />

import { getEcoDocumentOwner } from '@ecopages/core/client';
import type { EcoComponentConfig } from '@ecopages/core';
import {
	resolveEcoPageDataModuleUrl,
	resolveEcoPageDataProps,
	resolveEcoPageDataTiers,
} from '@ecopages/react/serialize-page-data-script';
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

type LoadPageModuleFromDocumentOptions = {
	/**
	 * Explicit page module URL to import instead of extracting one from the
	 * document page-data payload.
	 *
	 * React Router uses this during HMR-driven reloads so the active hot module
	 * entry wins over any static bootstrap asset references embedded in the HTML.
	 */
	moduleUrlOverride?: string;
};

/**
 * Reads the runtime page-module marker set by hydration for the current document.
 */
function extractComponentUrlFromMarker(doc: Document): string | null {
	if (doc === document && window.__ECO_PAGES__?.page?.module) {
		return window.__ECO_PAGES__.page.module;
	}
	return null;
}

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
 * Extracts serialized page props from window.__ECO_PAGES__.page or fetched document.
 *
 * @remarks
 * For the current document, returns props set by the hydration script.
 * For fetched documents, parses `#__ECO_PAGE_DATA__` directly.
 */
export function extractProps(doc: Document): PageProps {
	if (doc === document && window.__ECO_PAGES__?.page?.props) {
		return window.__ECO_PAGES__.page.props;
	}

	return resolveEcoPageDataProps(parsePageDataPayload(doc));
}

/**
 * Extracts the server-resolved layout tier props the same way {@link extractProps} reads props.
 *
 * @remarks
 * `undefined` means the document carries none, so layouts render through their props factories.
 */
export function extractTierProps(doc: Document): readonly PageProps[] | undefined {
	if (doc === document && window.__ECO_PAGES__?.page?.props) {
		return window.__ECO_PAGES__.page.tiers;
	}

	return resolveEcoPageDataTiers(parsePageDataPayload(doc));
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
 * 2. `window.__ECO_PAGES__.page.module` on the current document
 *
 * The bootstrap tag is the same module on every Page, so it never names the Page. Documents without an explicit
 * module source return `null`.
 */
export function extractComponentUrl(doc: Document): string | null {
	const manifestUrl = resolveEcoPageDataModuleUrl(parsePageDataPayload(doc));
	if (manifestUrl) {
		return manifestUrl;
	}

	return extractComponentUrlFromMarker(doc);
}

/**
 * The URL of the Page module the page is running when `moduleUrl` names that module, otherwise `moduleUrl`.
 *
 * @remarks
 * A document names its Page module at the version its source had when it rendered, while the page may run a newer
 * instance that a hot update imported. Importing the document's URL would create a second instance of the one
 * module, and the router would remount the tree instead of keeping it.
 */
function keepRunningModuleUrl(moduleUrl: string | null): string | null {
	const running = window.__ECO_PAGES__?.page?.module;
	if (moduleUrl && running && running.split('?')[0] === moduleUrl.split('?')[0]) {
		return running;
	}
	return moduleUrl;
}

/**
 * Loads the page module for a fetched or current document.
 *
 * @remarks
 * The router extracts the page module URL from the document page-data payload or the
 * runtime page marker. Callers can provide `options.moduleUrlOverride` when the
 * document is stale with respect to the active runtime module identity, such as
 * during HMR-driven current-page reloads.
 */
export async function loadPageModuleFromDocument(
	doc: Document,
	finalPath: string,
	options: LoadPageModuleFromDocumentOptions = {},
): Promise<LoadedPageModule | null> {
	const props = extractProps(doc);
	const tierProps = extractTierProps(doc);
	const componentUrl = options.moduleUrlOverride ?? keepRunningModuleUrl(extractComponentUrl(doc));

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
