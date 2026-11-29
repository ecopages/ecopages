import {
	resolveEcoPageDataModuleUrl,
	resolveEcoPageDataProps,
	resolveEcoPageDataRouter,
	resolveEcoPageDataTiers,
	type EcoPageDataProps,
} from './page-data-manifest.ts';

export type ReadPageDataDocumentResult = {
	moduleUrl?: string;
	props: EcoPageDataProps;
	tiers?: readonly EcoPageDataProps[];
	router?: unknown;
};

/**
 * Reads `__ECO_PAGE_DATA__` from `source`.
 *
 * @remarks
 * `moduleUrl` and `router` are set only when the document carries a valid envelope, and `tiers` only when it
 * carries valid server-resolved layout tier props. `source` defaults to the live document; a direct HMR update
 * passes the document it fetched, whose data is the newer.
 */
export function readPageDataDocument(source: Pick<Document, 'getElementById'> = document): ReadPageDataDocumentResult {
	const element = source.getElementById('__ECO_PAGE_DATA__');
	if (!element?.textContent) {
		return { props: {} };
	}

	try {
		const parsed: unknown = JSON.parse(element.textContent);
		const moduleUrl = resolveEcoPageDataModuleUrl(parsed) ?? undefined;
		const tiers = resolveEcoPageDataTiers(parsed);
		const router = resolveEcoPageDataRouter(parsed);
		return {
			...(moduleUrl && { moduleUrl }),
			props: resolveEcoPageDataProps(parsed),
			...(tiers && { tiers }),
			...(router !== undefined && { router }),
		};
	} catch {
		return { props: {} };
	}
}
