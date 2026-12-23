/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';
import type { PageQuery } from '@ecopages/core';
import { Loading, type JsxRenderable } from '@ecopages/jsx';
import { RadiantCounterComponent } from '@/components/radiant-counter.eco';
import { holdContent } from '@/data/streaming-gates';
import { contentSecurityPolicy } from '@/handlers/content-security-policy';

const Stock = async ({ query }: { query?: PageQuery }) => {
	await holdContent(query, 'stock', 800);
	return (
		<section class="card space-y-3" data-testid="stream-stock">
			<p>Stock: 12 lanterns, revealed by a script with the nonce</p>
			<RadiantCounterComponent id="nonce-radiant" />
		</section>
	);
};

export default eco.page<{}, JsxRenderable>({
	cache: 'dynamic',
	stream: true,
	middleware: [contentSecurityPolicy],
	dependencies: { components: [RadiantCounterComponent] },
	metadata: () => ({ title: 'Streaming with a nonce', description: 'A streamed Page under a script policy.' }),
	render: ({ query }) => (
		<main class="shell-main">
			<div class="page" data-testid="page-streaming-nonce">
				<header class="page-header">
					<h1 class="page-title">Streaming with a nonce</h1>
					<p class="page-lead">
						The Content Security Policy of this Page blocks inline scripts without the nonce of the request.
						The late part still appears, because its script has it.
					</p>
					<p class="page-lead">
						The policy covers scripts only. This Page has no shared Layout, because that Layout starts the
						browser router. A followed link would keep this policy, which blocks the inline scripts of the
						next Page. Without the router, links load whole documents.
					</p>
				</header>
				<Loading
					fallback={
						<p class="card animate-pulse text-muted" data-testid="stream-stock-fallback">
							Loading the stock
						</p>
					}
				>
					<Stock query={query} />
				</Loading>
				<a href="/streaming/" class="text-link text-sm">
					Back to streaming
				</a>
			</div>
		</main>
	),
});
