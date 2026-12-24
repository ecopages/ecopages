import { eco } from '@ecopages/core';

export type StoreAgentToolsProps = {
	collection?: string;
	category?: string;
};

/** Registers the site-wide WebMCP tools; it renders nothing visible. */
export const StoreAgentTools = eco.component({
	dependencies: {
		scripts: ['./store-agent-tools.script.ts'],
	},
	render: ({ collection = '', category = '' }: StoreAgentToolsProps) => (
		<store-agent-tools attr:collection={collection} attr:category={category} hidden />
	),
});
