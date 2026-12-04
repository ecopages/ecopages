import { definePost } from '@ecopages/core';
import { requireRevalidateToken, revalidateAction, revalidateSchema } from '@/lib/storefront/revalidate.server';

/**
 * Callers are servers and scripts that send a bearer token, so a request with no `Origin` passes the origin policy;
 * a browser request from another site is still refused.
 */
export const POST = definePost({
	crossSite: 'allow-non-browser',
	middleware: [requireRevalidateToken],
	schema: { body: revalidateSchema },
	handler: async ({ body, services }) => revalidateAction(body, { cache: services.cache }),
});
