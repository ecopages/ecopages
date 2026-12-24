import { eco } from '@ecopages/core';
import type { ErrorPageTemplateProps } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({
		title: 'Server Error',
		description: 'An unexpected error occurred while rendering this page.',
	}),

	render: ({ message, stack }: ErrorPageTemplateProps) => {
		return (
			<section class="page" data-testid="custom-500-page">
				<h1 class="page-title">Something went wrong</h1>
				<p class="page-lead max-w-2xl" safe>
					{message ??
						'This is the semantic 500.kita.tsx page discovered automatically from the pages directory.'}
				</p>
				{stack ? (
					<pre
						class="max-h-80 max-w-3xl overflow-x-auto whitespace-pre-wrap rounded-md border border-dashed p-4 text-left text-xs text-muted"
						safe
					>
						{stack}
					</pre>
				) : null}
				<div class="flex flex-wrap gap-3">
					<a href="/" class="button button--primary">
						Go back home
					</a>
				</div>
			</section>
		);
	},
});
