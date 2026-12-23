import { eco } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout';
import { showcasePatterns, type ShowcasePattern } from '@/data/demo-data';
import { getPageTestId } from '@/data/primary-links';

type CatalogPageProps = {
	pattern: ShowcasePattern | null;
};

export default eco.page<CatalogPageProps>({
	layout: BaseLayout,
	paths: async () => {
		return showcasePatterns.map((pattern) => ({ params: { slug: pattern.slug } }));
	},
	props: async ({ params }) => {
		const slug = params.slug as string;
		const pattern = showcasePatterns.find((entry) => entry.slug === slug) ?? null;
		return {
			pattern,
		};
	},
	metadata: ({ props }) => {
		if (!props.pattern) {
			return {
				title: 'Catalog entry missing',
				description: 'The requested catalog entry could not be resolved.',
			};
		}

		return {
			title: `${props.pattern.title} | Kitchen Sink`,
			description: props.pattern.summary,
		};
	},
	render: ({ params, pattern }) => {
		if (!pattern) {
			return (
				<header class="page-header">
					<h1 class="page-title">Unknown catalog entry</h1>
					<p class="page-lead">
						No static props were found for the slug <span class="font-mono">{params?.slug as string}</span>.
					</p>
				</header>
			);
		}

		return (
			<div class="page" data-testid={getPageTestId(`/catalog/${params?.slug as string}`)}>
				<header class="page-header">
					<h1 class="page-title">{pattern.title}</h1>
					<p class="page-lead">{pattern.summary}</p>
					<p class="page-lead">A dynamic route: static paths list its entries and static props fill them.</p>
				</header>
				<section class="page-section">
					<dl class="grid max-w-2xl grid-cols-[8rem_minmax(0,1fr)] gap-x-4 gap-y-2 text-sm leading-6">
						<dt class="label leading-6">Slug</dt>
						<dd class="font-mono">{pattern.slug}</dd>
						<dt class="label leading-6">Stage</dt>
						<dd class="capitalize">{pattern.stage}</dd>
						<dt class="label leading-6">Release lane</dt>
						<dd>{pattern.release}</dd>
					</dl>
					<div class="flex flex-wrap gap-2">
						{pattern.highlights.map((highlight) => (
							<span class="badge">{highlight}</span>
						))}
					</div>
				</section>
				<section class="page-section">
					<h2 class="section-title">Other entries</h2>
					<ul class="space-y-1 text-sm leading-6">
						{showcasePatterns
							.filter((entry) => entry !== pattern)
							.map((entry) => (
								<li>
									<a href={`/catalog/${entry.slug}/`} class="text-link">
										{entry.title}
									</a>
								</li>
							))}
					</ul>
				</section>
			</div>
		);
	},
});
