import {
	type EcoPageDataManifest,
	type EcoPageDataProps,
	resolvePageDataDocumentPayload,
} from './page-data-manifest.ts';

export {
	ECO_PAGE_DATA_SCHEMA_VERSION,
	ECO_PAGE_DATA_ROUTER_KEY,
	ECO_PAGE_DATA_TIERS_KEY,
	createEcoPageDataManifest,
	isEcoPageDataManifest,
	resolveEcoPageDataModuleUrl,
	resolveEcoPageDataProps,
	resolveEcoPageDataRouter,
	resolveEcoPageDataTiers,
	resolvePageDataDocumentPayload,
	type EcoPageDataManifest,
	type EcoPageDataProps,
} from './page-data-manifest.ts';

/**
 * Escapes page data JSON for safe embedding in HTML script bodies.
 */
export function escapePageDataJson(pageProps: EcoPageDataManifest | EcoPageDataProps | undefined): string {
	return JSON.stringify(pageProps ?? {}).replace(/</g, '\\u003c');
}

/**
 * Emits the canonical `__ECO_PAGE_DATA__` script tag: JSON, never executable.
 */
export function serializePageDataScript(pageProps: EcoPageDataManifest | EcoPageDataProps | undefined): string {
	return `<script id="__ECO_PAGE_DATA__" type="application/json">${escapePageDataJson(pageProps)}</script>`;
}

/**
 * Emits the page-data envelope of a hydrating Page.
 *
 * @remarks
 * It builds the envelope through {@link resolvePageDataDocumentPayload}, as `EcoPropsScript` does, so the reserved
 * tiers key in `props` becomes the envelope's `tiers` and never stays in the page props.
 */
export function serializePageDataManifestScript(input: { moduleUrl: string; props: EcoPageDataProps }): string {
	return serializePageDataScript(resolvePageDataDocumentPayload(input.props, { moduleUrl: input.moduleUrl }));
}
