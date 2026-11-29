import { defineGet } from '@ecopages/core';
import { entries } from 'ecopages:content/docs';
import { renderLlmsIndex } from '@/lib/docs/llms-index';
import { configuredSiteOrigin } from '@/lib/docs/site-meta';

export const paths = () => [{ params: {} }];

export const GET = defineGet({
	handler: () =>
		new Response(renderLlmsIndex(entries, configuredSiteOrigin()), {
			headers: { 'Content-Type': 'text/plain; charset=utf-8' },
		}),
});
