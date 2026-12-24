import { eco } from '@ecopages/core';

/**
 * The host that offers the store's tools to an agent in the shopper's browser, through WebMCP.
 *
 * @remarks
 * `ucp` is set for a connected Shopify store, which adds `get_ucp_profile`.
 */
export const StoreAgentToolsHost = eco.component({
	dependencies: {
		scripts: ['./store-agent-tools.script.ts'],
	},
	render: ({ ucp = false }: { ucp?: boolean }) => (
		<store-agent-tools bool:ucp={ucp} data-eco-persist="store-agent-tools" hidden />
	),
});
