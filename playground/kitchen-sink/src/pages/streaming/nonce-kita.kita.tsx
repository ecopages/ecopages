import { eco } from '@ecopages/core';
import type { PageQuery } from '@ecopages/core';
import { AutoSuspense } from '@kitajs/html/suspense';
import { KitaCounter } from '@/components/kita-counter.kita';
import { holdContent } from '@/data/streaming-gates';
import { contentSecurityPolicy } from '@/handlers/content-security-policy';

async function Stock({ query }: { query?: PageQuery }) {
	await holdContent(query, 'stock', 800);
	return (
		<section class="card space-y-3" data-testid="stream-stock">
			<p>Stock: 12 lanterns, revealed by a script with the nonce</p>
			<KitaCounter />
		</section>
	);
}

export default eco.page({
	cache: 'dynamic',
	stream: true,
	middleware: [contentSecurityPolicy],
	dependencies: { components: [KitaCounter] },
	metadata: () => ({ title: 'Kita streaming with a nonce', description: 'A streamed Kita Page under a policy.' }),
	render: ({ query }) => (
		<main class="shell-main">
			<div class="page" data-testid="page-streaming-nonce-kita">
				<header class="page-header">
					<h1 class="page-title">Kita streaming with a nonce</h1>
					<p class="page-lead">
						The same script policy on a Kita Page. The script of <code safe>{'<AutoSuspense>'}</code> has
						the nonce of the request.
					</p>
					<p class="page-lead">
						There is no shared Layout here, because it starts the browser router, and a followed link would
						keep this policy.
					</p>
				</header>
				<AutoSuspense
					fallback={
						<p class="card animate-pulse text-muted" data-testid="stream-stock-fallback">
							Loading the stock
						</p>
					}
				>
					<Stock query={query} />
				</AutoSuspense>
				<a href="/streaming/" class="text-link text-sm">
					Back to streaming
				</a>
			</div>
		</main>
	),
});
