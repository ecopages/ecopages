/** @jsxImportSource @ecopages/jsx */
import { eco } from '@ecopages/core';
import type { JsxRenderable } from '@ecopages/jsx';
import { EcoEmbed } from '@ecopages/ecopages-jsx/eco-embed';
import {
	integrationMatrixHostShellIds,
	integrationMatrixHostShellLeafText,
	integrationMatrixShellCounterCases,
	integrationMatrixTestIds,
} from '@/data/integration-matrix';
import { BaseLayout } from '@/layouts/base-layout';
import { IntegrationCounterGroup } from '@/components/integration-counter-group.kita';
import { EcopagesJsxShell } from '@ecopages/testing/kitchen-sink/ecopages-jsx-shell';
import { KitaShell } from '@ecopages/testing/kitchen-sink/kita-shell';
import { LitShell } from '@ecopages/testing/kitchen-sink/lit-shell';
import { ReactShell } from '@ecopages/testing/kitchen-sink/react-shell';

const renderCounterGroup = (testId: string, radiantId: string) =>
	IntegrationCounterGroup({ testId, radiantId }) as unknown as JsxRenderable;

export default eco.page<{}, JsxRenderable>({
	dependencies: {
		components: [KitaShell, LitShell, EcopagesJsxShell, ReactShell],
		stylesheets: ['./integration-matrix.css'],
	},
	layout: BaseLayout,
	metadata: () => ({
		title: 'Ecopages JSX Entry Matrix',
		description:
			'Ecopages-JSX-first route that renders the same shared shell stack and counter set as the other hosts.',
	}),
	render: () => (
		<div class="page">
			<header class="page-header">
				<h1 class="page-title">Ecopages JSX host</h1>
				<p class="page-lead">
					Ecopages JSX owns this route. It nests the same shells and shows the same four counters as the other
					hosts.
				</p>
			</header>

			<section class="page-section" data-testid={integrationMatrixTestIds.hostShellStack}>
				<h2 class="section-title">Shared host shell stack</h2>
				<EcoEmbed component={EcopagesJsxShell} props={{ id: integrationMatrixHostShellIds['ecopages-jsx'] }}>
					<EcoEmbed component={KitaShell} props={{ id: integrationMatrixHostShellIds.kita }}>
						<EcoEmbed component={LitShell} props={{ id: integrationMatrixHostShellIds.lit }}>
							<EcoEmbed component={ReactShell} props={{ id: integrationMatrixHostShellIds.react }}>
								{integrationMatrixHostShellLeafText}
							</EcoEmbed>
						</EcoEmbed>
					</EcoEmbed>
				</EcoEmbed>
			</section>

			<section class="page-section">
				<h2 class="section-title">Counters</h2>
				{renderCounterGroup(integrationMatrixTestIds.ecopagesJsxCounters, 'ecopages-jsx-entry-radiant')}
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
								{renderCounterGroup(item.testId, item.radiantId)}
							</EcoEmbed>
						);
					})}
				</div>
			</section>
		</div>
	),
});
