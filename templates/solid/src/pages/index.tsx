import { eco, withBasePath } from '@ecopages/core';
import { EcoImage } from '@ecopages/image-processor/component/solid';
import type { JSX } from '@solidjs/web';
import { logoOnGhDarkPng } from 'ecopages:images';
import { Counter } from '@/components/counter';
import { BaseLayout } from '@/layouts/base-layout';
import './index.css';

type CardProps = {
	title: string;
	description: string;
	href: string;
	label: string;
	children?: JSX.Element;
};

function Card(props: CardProps) {
	return (
		<article class="showcase-card">
			<div class="card-body">
				<h2 class="section-title">{props.title}</h2>
				<p class="section-desc">{props.description}</p>
				{props.children}
			</div>
			<div class="card-actions">
				<a href={props.href} class="card-link">
					{props.label}
				</a>
			</div>
		</article>
	);
}

export default eco.page<object, JSX.Element>({
	layout: BaseLayout,
	metadata: () => ({ title: 'Ecopages Solid', description: 'Build an HTML-first application with Ecopages Solid.' }),
	render: () => (
		<div class="showcase">
			<div class="welcome-alert">
				<h1 class="welcome-alert__title">Welcome to Ecopages</h1>
				<p class="welcome-alert__desc">Server-rendered pages that Solid takes over in the browser.</p>
			</div>
			<div class="showcase-grid">
				<Card
					title="Fine-grained updates"
					description="Only the number changes when you click. The rest of the page stays the HTML the server sent."
					href={withBasePath('/about/')}
					label="How this template works"
				>
					<div class="card-demo">
						<Counter defaultValue={0} />
					</div>
				</Card>
				<Card
					title="Streaming"
					description="The page arrives at once. Each slow part follows when it is ready."
					href={withBasePath('/streaming/')}
					label="Open the streamed page"
				/>
				<Card
					title="Optimized images"
					description="Images become responsive variants in modern formats at build time."
					href={withBasePath('/image/')}
					label="See image optimization"
				>
					<div class="image-demo">
						<EcoImage {...logoOnGhDarkPng} alt="Logo on GitHub dark" width={120} class="rounded" />
					</div>
				</Card>
				<Card
					title="Enhanced navigation"
					description="Links swap the page without a full load, with view transitions between shared elements."
					href={withBasePath('/image-detail/')}
					label="Try the image transition"
				/>
			</div>
		</div>
	),
});
