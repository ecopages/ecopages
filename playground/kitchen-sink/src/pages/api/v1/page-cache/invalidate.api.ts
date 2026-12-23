import { definePost } from '@ecopages/core';
import { pageCacheDemo } from '@/data/page-cache-demo';

/**
 * Drops every cached copy of the page cache demo. The cache is off under `ecopages dev`, which has nothing to drop.
 *
 * @remarks
 * It is open to every visitor of this site because it is a demo. A real endpoint checks a secret before it
 * invalidates anything.
 */
export const POST = definePost({
	handler: async ({ services, response }) => {
		await services.cache?.invalidateByTags([pageCacheDemo.tag]);
		return response.json({ revalidated: services.cache !== null });
	},
});
