import { eco } from '@ecopages/core';
import {
	integrationMatrixHostShellIds,
	integrationMatrixHostShellLeafText,
	integrationMatrixShellCounterCases,
	integrationMatrixTestIds,
} from '@/data/integration-matrix';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { BaseLayout } from '@/layouts/base-layout';
import { IntegrationCounterGroup } from '@/components/integration-counter-group.kita';
import { EcopagesJsxShell } from '@ecopages/testing/kitchen-sink/ecopages-jsx-shell';
import { KitaShell } from '@ecopages/testing/kitchen-sink/kita-shell';
import { LitShell } from '@ecopages/testing/kitchen-sink/lit-shell';
import { ReactShell } from '@ecopages/testing/kitchen-sink/react-shell';

export default eco.page({
	dependencies: {
		components: [KitaShell, LitShell, EcopagesJsxShell, ReactShell],
		stylesheets: ['./integration-matrix.css'],
	},
	layout: BaseLayout,
	metadata: () => ({
		title: 'React Shell Matrix',
		description:
			'A Kita Page whose outermost shell is a React Component, with the shell stack and counters of the other hosts.',
	}),
	render: () => (
		<div class="page">
			<header class="page-header">
				<h1 class="page-title">React shell</h1>
				<p class="page-lead">
					Kita owns this route, and a React Component is the outermost shell. It nests the same shells and
					shows the same four counters as the other hosts.
				</p>
			</header>

			<section class="page-section" data-testid={integrationMatrixTestIds.hostShellStack}>
				<h2 class="section-title">Shared host shell stack</h2>
				<EcoEmbed component={ReactShell} props={{ id: integrationMatrixHostShellIds.react }}>
					<EcoEmbed component={KitaShell} props={{ id: integrationMatrixHostShellIds.kita }}>
						<EcoEmbed component={LitShell} props={{ id: integrationMatrixHostShellIds.lit }}>
							<EcoEmbed
								component={EcopagesJsxShell}
								props={{ id: integrationMatrixHostShellIds['ecopages-jsx'] }}
							>
								{integrationMatrixHostShellLeafText}
							</EcoEmbed>
						</EcoEmbed>
					</EcoEmbed>
				</EcoEmbed>
			</section>

			<section class="page-section">
				<h2 class="section-title">Counters</h2>
				<IntegrationCounterGroup
					testId={integrationMatrixTestIds.reactCounters}
					radiantId="react-entry-radiant"
				/>
			</section>

			<section class="page-section" data-testid={integrationMatrixTestIds.shellCounters}>
				<h2 class="section-title">Every counter inside every shell</h2>
				<div class="grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
					{integrationMatrixShellCounterCases.map((item) => {
						const component = {
							kita: KitaShell,
							lit: LitShell,
							react: ReactShell,
							'ecopages-jsx': EcopagesJsxShell,
						}[item.shell];

						return (
							<EcoEmbed component={component} props={{ id: item.shellId }}>
								<IntegrationCounterGroup testId={item.testId} radiantId={item.radiantId} />
							</EcoEmbed>
						);
					})}
				</div>
			</section>
		</div>
	),
});
