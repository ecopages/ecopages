import { parseEcoPageData, type EcoPageDataProps } from './page-data-manifest.ts';

/**
 * What a document's page data gives a bootstrap.
 *
 * @remarks
 * `moduleUrl`, `tiers` and `router` are set only when the document carries a valid envelope that holds them.
 * `TRouter` is the shape of the options the router adapter wrote: the adapter and its bootstrap are one package,
 * so the bootstrap names the type its adapter serialized, and the reader does not check it.
 */
export type PageData<TRouter = unknown> = {
	moduleUrl?: string;
	props: EcoPageDataProps;
	tiers?: readonly EcoPageDataProps[];
	/** The JSON options of the router adapter. */
	router?: TRouter;
};

/**
 * Reads `__ECO_PAGE_DATA__` from `source`.
 *
 * @remarks
 * A document without the script, or whose payload is not a valid envelope, carries no page data: its props are
 * empty and it names no module. A script whose text is not JSON throws, with the parse error as `cause`, since
 * reading it as empty props would hydrate the Page with no data and no word of why. `source` defaults to the live
 * document; a direct HMR update passes the document it fetched, whose data is the newer.
 *
 * @throws {Error} When the script text is not valid JSON.
 */
export function readPageDataDocument<TRouter = unknown>(
	source: Pick<Document, 'getElementById'> = document,
): PageData<TRouter> {
	const element = source.getElementById('__ECO_PAGE_DATA__');
	if (!element?.textContent) {
		return { props: {} };
	}

	let parsed: unknown;
	try {
		parsed = JSON.parse(element.textContent);
	} catch (error) {
		throw new Error('[ecopages] __ECO_PAGE_DATA__ is not valid JSON', { cause: error });
	}

	const manifest = parseEcoPageData(parsed);
	if (!manifest) {
		return { props: {} };
	}

	const { moduleUrl, props, tiers, router } = manifest;
	return { moduleUrl, props, ...(tiers && { tiers }), ...(router !== undefined && { router: router as TRouter }) };
}
