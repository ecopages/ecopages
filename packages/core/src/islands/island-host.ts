import { rewriteLeadingElement } from '../html/html-rewriter.ts';
import { hasSingleRootElement } from '../html/single-root-element.ts';

export const ECO_ISLAND_HOST_ATTRIBUTE = 'data-eco-island';
export const ECO_ISLAND_INTEGRATION_ATTRIBUTE = 'data-eco-island-integration';
export const ECO_ISLAND_COMPONENT_ID_ATTRIBUTE = 'data-eco-component-id';
export const ECO_ISLAND_COMPONENT_KEY_ATTRIBUTE = 'data-eco-component-key';
export const ECO_ISLAND_PROPS_ATTRIBUTE = 'data-eco-props';

export type IslandHostAttributesInput = {
	integrationName: string;
	componentInstanceId: string;
	componentKey?: string;
	props?: Record<string, unknown>;
	existing?: Record<string, string>;
};

/**
 * @remarks Presence marker for hydratable component hosts, similar in spirit to Astro's `astro-island`.
 */
function mergeIslandHostAttributes(input: {
	integrationName: string;
	componentInstanceId: string;
	existing?: Record<string, string>;
}): Record<string, string> {
	return {
		...input.existing,
		[ECO_ISLAND_HOST_ATTRIBUTE]: '',
		[ECO_ISLAND_COMPONENT_ID_ATTRIBUTE]:
			input.existing?.[ECO_ISLAND_COMPONENT_ID_ATTRIBUTE] ?? input.componentInstanceId,
		[ECO_ISLAND_INTEGRATION_ATTRIBUTE]: input.integrationName,
	};
}

/**
 * Encodes island props for `data-eco-props` as base64 of their UTF-8 JSON.
 *
 * @remarks
 * `btoa` accepts Latin-1 only, so the JSON is encoded to UTF-8 bytes first. Text such as `€`, CJK or emoji
 * would otherwise throw during SSR.
 */
export function encodeIslandProps(props: Record<string, unknown>): string {
	let binary = '';
	for (const byte of new TextEncoder().encode(JSON.stringify(props))) {
		binary += String.fromCharCode(byte);
	}
	return btoa(binary);
}

export function buildIslandHostAttributes(input: IslandHostAttributesInput): Record<string, string> {
	const attributes = mergeIslandHostAttributes(input);

	if (input.componentKey) {
		attributes[ECO_ISLAND_COMPONENT_KEY_ATTRIBUTE] = input.componentKey;
	}

	if (input.props !== undefined) {
		attributes[ECO_ISLAND_PROPS_ATTRIBUTE] = encodeIslandProps(input.props);
	}

	return attributes;
}

export function componentRenderHasIslandBootstrap(assets: Array<{ kind: string }> | undefined): boolean {
	return (assets ?? []).some((asset) => asset.kind === 'script');
}

type IslandHostRenderResult = {
	html: string;
	integrationName: string;
	rootAttributes?: Record<string, string>;
};

/**
 * Stamps the render result's root as an Island Host when the component ships its own client script.
 *
 * @param ownAssets - Assets of the component and its same-Integration nested components, excluding Foreign Children
 * and the Foreign Subtrees rendered inside it.
 * @remarks A component without scripts that wraps an island is not an island itself.
 */
export function finalizeIslandComponentRender<T extends IslandHostRenderResult>(
	input: { integrationContext?: { componentInstanceId?: string } },
	result: T,
	ownAssets: Array<{ kind: string }> | undefined,
): T {
	return stampIslandHost(input, result, componentRenderHasIslandBootstrap(ownAssets));
}

function startsWithIslandHost(html: string): boolean {
	let isHost = false;
	rewriteLeadingElement(html, (element) => {
		isHost = element.hasAttribute(ECO_ISLAND_HOST_ATTRIBUTE);
	});
	return isHost;
}

/**
 * Stamps the render result's root as an Island Host when `shipsScript` says the component ships its own client
 * script, the render carries a component instance id and its HTML has a single root element.
 *
 * @remarks
 * An element carries at most one Island Host. A root that is one already, such as an island a component returns as it
 * got it, belongs to the component that made it and is not stamped again.
 */
export function stampIslandHost<T extends IslandHostRenderResult>(
	input: { integrationContext?: { componentInstanceId?: string } },
	result: T,
	shipsScript: boolean,
): T {
	const componentInstanceId = input.integrationContext?.componentInstanceId;
	const { html } = result;
	if (!componentInstanceId || !shipsScript || !hasSingleRootElement(html) || startsWithIslandHost(html)) {
		return result;
	}

	return {
		...result,
		rootAttributes: mergeIslandHostAttributes({
			integrationName: result.integrationName,
			componentInstanceId,
			existing: result.rootAttributes,
		}),
	};
}
