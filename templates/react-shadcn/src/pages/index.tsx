import { eco, withBasePath } from '@ecopages/core';
import { EcoImage } from '@ecopages/image-processor/component/react';
import { logoOnGhDarkPng } from 'ecopages:images';
import { ComponentSamples } from '@/components/component-samples';
import { Counter } from '@/components/counter';
import { LinkButton } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { BaseLayout } from '@/layouts/base-layout';
import ShowcaseMdx from '@/components/showcase.mdx';
import './index.css';

const CARDS = [
	{
		title: 'Interactive on demand',
		description: 'The counter is a React component. React hydrates the page, so its buttons respond.',
		cta: { href: 'https://ecopages.app/docs/reference/eco-namespace', label: 'Read about islands' },
		demo: 'counter',
	},
	{
		title: 'MDX as components',
		description: 'Import Markdown content directly into a page and compose it alongside other components.',
		cta: { href: '/about/', label: 'Open the content page' },
		demo: 'mdx',
	},
	{
		title: 'Optimized images',
		description: 'Images are processed at build time into responsive variants and modern formats.',
		cta: { href: '/image/', label: 'See image optimization' },
		demo: 'image',
	},
	{
		title: 'Enhanced navigation',
		description: 'Page loads become smooth SPA navigations with shared-element view transitions.',
		cta: { href: '/image-detail/', label: 'Try the image transition' },
		demo: null,
	},
] as const;

export default eco.page({
	layout: { component: BaseLayout, props: () => ({ prose: false }) },
	metadata: () => ({
		title: 'Ecopages React + shadcn',
		description: 'Build an HTML-first application with Ecopages React and shadcn/ui on React Aria.',
	}),
	render: () => (
		<div className="showcase">
			<Card>
				<CardHeader>
					<CardTitle>shadcn/ui on React Aria</CardTitle>
					<CardDescription>
						components.json uses the aria-vega style. Button, Card, and Input show the installed React Aria
						components.
					</CardDescription>
				</CardHeader>
				<CardContent>
					<ComponentSamples />
				</CardContent>
				<CardFooter>
					<LinkButton href="https://ui.shadcn.com/docs/components/aria/button" variant="link">
						Component docs
					</LinkButton>
				</CardFooter>
			</Card>
			<div className="welcome-alert">
				<h1 className="welcome-alert__title">Welcome to Ecopages</h1>
				<p className="welcome-alert__desc">
					A static-first foundation for expressive pages and islands of interactivity.
				</p>
			</div>
			<div className="showcase-grid">
				{CARDS.map((card) => (
					<article key={card.title} className="showcase-card">
						<div className="card-body">
							<h2 className="section-title">{card.title}</h2>
							<p className="section-desc">{card.description}</p>
							{card.demo === 'counter' ? (
								<div className="card-demo">
									<Counter defaultValue={0} />
								</div>
							) : card.demo === 'mdx' ? (
								<div className="card-demo mdx-preview prose">
									<ShowcaseMdx />
								</div>
							) : card.demo === 'image' ? (
								<div className="image-demo">
									<EcoImage
										{...logoOnGhDarkPng}
										alt="Logo on GitHub dark"
										width={120}
										className="rounded"
									/>
								</div>
							) : null}
						</div>
						<div className="card-actions">
							<a
								href={card.cta.href.startsWith('/') ? withBasePath(card.cta.href) : card.cta.href}
								className="card-link"
							>
								{card.cta.label}
							</a>
						</div>
					</article>
				))}
			</div>
		</div>
	),
});
