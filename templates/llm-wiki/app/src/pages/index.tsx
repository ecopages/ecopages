import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { CatalogSearchHero } from '@/components/catalog-search-hero';
import { docs } from '@/docs.config';
import { entries } from 'ecopages:content/wiki';
import { WikiLayout } from '@/layouts/wiki-layout';
import './index.css';

export default eco.page<{}, JsxRenderable>({
	layout: WikiLayout,
	metadata: () => ({
		title: docs.site.title,
		description: 'Catalog of wiki pages, grouped by category.',
		url: '/',
	}),
	render: () => (
		<div class="catalog-home">
			<header class="catalog-hero">
				<h1>Index</h1>
				<p>Catalog of wiki pages, grouped by category.</p>
				<CatalogSearchHero />
			</header>
			{docs.nav(entries).sections.map((section) => (
				<>
					<h2>{section.title}</h2>
					<ul>
						{[...(section.landing ? [section.landing] : []), ...section.items].map((page) => (
							<li>
								<a href={docs.urls.href(page.href)}>{page.title}</a>
								{` — ${page.description}`}
							</li>
						))}
					</ul>
				</>
			))}
		</div>
	),
});
