import { eco } from '@ecopages/core';
import { CACHE_TAGS, CATALOG_REVALIDATE_SECONDS } from '@/lib/commerce/cache-tags';
import { getCommerce } from '@/lib/commerce/provider.server';
import { pageTitle } from '@/lib/page-title.server';
import { storePaths } from '@/lib/store-urls';
import { StoreLayout } from '@/layouts/store-layout/store-layout';

/**
 * Links to the policies the store has published. A Shopify store publishes only the ones its owner filled in.
 */
export default eco.page({
	layout: StoreLayout,
	cache: { revalidate: CATALOG_REVALIDATE_SECONDS, tags: [CACHE_TAGS.policies] },
	props: async () => ({ policies: await getCommerce().listPolicies() }),
	metadata: async () => ({
		title: await pageTitle('Store policies'),
		description: 'Shipping, returns, privacy and terms.',
		url: storePaths.policies(),
	}),
	render: ({ policies }) => (
		<div class="flex max-w-prose flex-col gap-4">
			<h1 class="page-title">Store policies</h1>
			{policies.length ? (
				<ul class="flex flex-col gap-2">
					{policies.map((policy) => (
						<li>
							<a class="text-link" href={storePaths.policy(policy.handle)}>
								{policy.title}
							</a>
						</li>
					))}
				</ul>
			) : (
				<p>This store has not published any policies yet.</p>
			)}
		</div>
	),
});
