import { eco } from '@ecopages/core';
import { BaseLayout } from '@/layouts/base-layout';
import type { ReleaseNote } from '@/data/demo-data';
import { getPageTestId } from '@/data/primary-links';

type LatestReleaseViewProps = {
	release: ReleaseNote;
};

export default eco.page({
	layout: BaseLayout,
	metadata: ({ props }) => ({
		title: `${props.release.title} | Latest release`,
		description: props.release.body,
	}),
	render: ({ release }: LatestReleaseViewProps) => {
		return (
			<div class="page" data-testid={getPageTestId('/latest')}>
				<header class="page-header">
					<h1 class="page-title">ctx.render()</h1>
					<p class="page-lead">
						A handler in <span class="font-mono">app.ts</span> renders this view with the newest release
						note as its props.
					</p>
				</header>
				<section class="page-section max-w-2xl text-sm leading-6">
					<p class="label">Release {release.version}</p>
					<h2 class="section-title">{release.title}</h2>
					<p class="text-muted">{release.body}</p>
					<ul class="list-disc pl-5 text-muted">
						{release.highlights.map((highlight) => (
							<li>{highlight}</li>
						))}
					</ul>
				</section>
			</div>
		);
	},
});
