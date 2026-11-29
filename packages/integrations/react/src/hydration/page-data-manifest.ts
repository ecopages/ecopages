/**
 * Versioned React page-data document payload.
 *
 * @remarks
 * The `__ECO_PAGE_DATA__` script is non-executable JSON that carries what a static bootstrap needs to hydrate the
 * Page: the URL of its module, its props, the props each layout tier renders with and the options of the router
 * adapter. A hydrating Page always has `moduleUrl`, whether or not a router is configured. The bootstrap, shipped
 * by `@ecopages/react` or by a router package, is the same module on every Page and reads this document each time
 * it activates.
 *
 * A document that is not a valid `schemaVersion: 2` envelope carries no page data: its props are empty and it
 * names no module. Nothing reads an older or a flat payload.
 */
export const ECO_PAGE_DATA_SCHEMA_VERSION = 2 as const;

/** Reserved key carrying `tiers` inside the flat props an `EcoPropsScript` or a serializer is given. */
export const ECO_PAGE_DATA_TIERS_KEY = '__ecoTiers';

/**
 * Reserved key carrying the router adapter options inside the flat props an `EcoPropsScript` or a serializer is
 * given.
 *
 * @remarks
 * The renderer hands the document shell one `pageProps` record, typed `Record<string, unknown>` by core's
 * `HtmlTemplateProps`, and the shell's script turns it into the envelope. A typed `router` field beside it would put
 * a React router's data into core's Html contract, which carries `pageModuleUrl` and nothing else of the
 * hydration data. The key rides in that record and {@link resolvePageDataDocumentPayload} lifts it into the
 * envelope's `router`, so it never stays in the page props.
 */
export const ECO_PAGE_DATA_ROUTER_KEY = '__ecoRouter';

export type EcoPageDataProps = Record<string, unknown>;

export type EcoPageDataManifest = {
	schemaVersion: typeof ECO_PAGE_DATA_SCHEMA_VERSION;
	moduleUrl: string;
	props: EcoPageDataProps;
	/** The props each layout tier renders with, outer to inner, resolved on the server. */
	tiers?: readonly EcoPageDataProps[];
	/** The JSON options of the router adapter, which its bootstrap reads. */
	router?: unknown;
};

function isPlainObject(value: unknown): value is EcoPageDataProps {
	return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Returns whether a parsed JSON value is a page-data envelope.
 */
export function isEcoPageDataManifest(value: unknown): value is EcoPageDataManifest {
	if (!isPlainObject(value)) {
		return false;
	}

	return (
		value.schemaVersion === ECO_PAGE_DATA_SCHEMA_VERSION &&
		typeof value.moduleUrl === 'string' &&
		isPlainObject(value.props)
	);
}

function toTiers(value: unknown): readonly EcoPageDataProps[] | undefined {
	return Array.isArray(value) && value.every(isPlainObject) ? (value as EcoPageDataProps[]) : undefined;
}

/**
 * Parses a parsed JSON value as a page-data envelope, and as nothing else.
 *
 * @remarks
 * Returns `null` for a payload that is not a `schemaVersion: 2` envelope with a module URL and props, such as a flat
 * or older one. `tiers` is kept only when it is an array of plain objects, so a malformed value falls back to
 * layout factories instead of rendering a layout with garbage props.
 */
export function parseEcoPageData(payload: unknown): EcoPageDataManifest | null {
	if (!isEcoPageDataManifest(payload)) {
		return null;
	}

	return createEcoPageDataManifest({
		moduleUrl: payload.moduleUrl,
		props: payload.props,
		tiers: toTiers(payload.tiers),
		router: payload.router,
	});
}

/**
 * Builds the page-data envelope of a hydrating Page.
 */
export function createEcoPageDataManifest(input: {
	moduleUrl: string;
	props: EcoPageDataProps;
	tiers?: readonly EcoPageDataProps[];
	router?: unknown;
}): EcoPageDataManifest {
	return {
		schemaVersion: ECO_PAGE_DATA_SCHEMA_VERSION,
		moduleUrl: input.moduleUrl,
		props: input.props,
		...(input.tiers && { tiers: input.tiers }),
		...(input.router !== undefined && { router: input.router }),
	};
}

/**
 * Builds the document payload from props and the module that renders them.
 *
 * @remarks
 * Shared by the server serializers and `EcoPropsScript`, so the envelope rules stay in one place. A valid envelope
 * is returned as is. Flat props are wrapped, and the reserved {@link ECO_PAGE_DATA_TIERS_KEY} and
 * {@link ECO_PAGE_DATA_ROUTER_KEY} are lifted into the envelope's `tiers` and `router`, so neither stays in the
 * page props. Without a `moduleUrl` the Page does not hydrate and the props are returned flat, which no bootstrap
 * reads.
 */
export function resolvePageDataDocumentPayload(
	data: EcoPageDataProps,
	options?: { moduleUrl?: string },
): EcoPageDataProps | EcoPageDataManifest {
	if (isEcoPageDataManifest(data)) {
		return data;
	}

	const moduleUrl = options?.moduleUrl;
	if (!moduleUrl) {
		return { ...data };
	}

	const { [ECO_PAGE_DATA_TIERS_KEY]: rawTiers, [ECO_PAGE_DATA_ROUTER_KEY]: router, ...props } = data;
	return createEcoPageDataManifest({ moduleUrl, props, tiers: toTiers(rawTiers), router });
}
