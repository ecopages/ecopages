import { type EcoPageDataManifest } from './page-data-manifest.ts';

export {
	ECO_PAGE_DATA_SCHEMA_VERSION,
	createEcoPageDataManifest,
	isEcoPageDataManifest,
	parseEcoPageData,
	type EcoPageDataManifest,
	type EcoPageDataProps,
} from './page-data-manifest.ts';

/**
 * Emits the canonical `__ECO_PAGE_DATA__` script tag: JSON, never executable.
 *
 * @remarks
 * `<` is escaped, so no value can close the script.
 */
export function serializePageDataScript(manifest: EcoPageDataManifest): string {
	return `<script id="__ECO_PAGE_DATA__" type="application/json">${JSON.stringify(manifest).replace(/</g, '\\u003c')}</script>`;
}
