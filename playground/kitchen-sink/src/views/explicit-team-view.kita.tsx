import { eco } from '@ecopages/core';
import { studioCrew } from '@/data/demo-data';
import { BaseLayout } from '@/layouts/base-layout';
import { getPageTestId } from '@/data/primary-links';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({
		title: 'Explicit team route',
		description:
			'A page registered directly in app.ts while still using the normal EcoPages layout and HTML shell.',
	}),
	render: () => {
		return (
			<div class="page" data-testid={getPageTestId('/explicit/team')}>
				<header class="page-header">
					<h1 class="page-title">Explicit route</h1>
					<p class="page-lead">
						<span class="font-mono">app.ts</span> registers this route, not the pages folder. It uses the
						same Layout, metadata and dependencies as any Page.
					</p>
				</header>
				<ul class="max-w-2xl divide-y divide-border border-y border-border">
					{studioCrew.map((member) => (
						<li class="py-3 text-sm leading-6">
							<h2 class="section-title">{member.name}</h2>
							<p class="text-muted">
								{member.focus}: {member.track}
							</p>
						</li>
					))}
				</ul>
			</div>
		);
	},
});
