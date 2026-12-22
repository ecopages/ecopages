import { eco } from '@ecopages/core';
import type { EcoPagesElement } from '@ecopages/core';
import { html } from 'lit/static-html.js';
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

export default eco.page<{}, EcoPagesElement>({
	dependencies: {
		components: [KitaShell, LitShell, EcopagesJsxShell, ReactShell],
		stylesheets: ['./integration-matrix.css'],
	},
	layout: BaseLayout,
	metadata: () => ({
		title: 'Lit Entry Matrix',
		description: 'Lit-first route that renders the same shared shell stack and counter set as the other hosts.',
	}),
	render: () =>
		html`<div class="page">
			<header class="page-header">
				<h1 class="page-title">Lit host</h1>
				<p class="page-lead">
					Lit owns this route. It nests the same shells and shows the same four counters as the other hosts.
				</p>
			</header>

			<section class="page-section" data-testid=${integrationMatrixTestIds.hostShellStack}>
				<h2 class="section-title">Shared host shell stack</h2>
				${eco.embed(
					LitShell,
					{ id: integrationMatrixHostShellIds.lit },
					eco.embed(
						KitaShell,
						{ id: integrationMatrixHostShellIds.kita },
						eco.embed(
							ReactShell,
							{ id: integrationMatrixHostShellIds.react },
							eco.embed(
								EcopagesJsxShell,
								{ id: integrationMatrixHostShellIds['ecopages-jsx'] },
								integrationMatrixHostShellLeafText,
							),
						),
					),
				)}
			</section>

			<section class="page-section">
				<h2 class="section-title">Counters</h2>
				${IntegrationCounterGroup({
					testId: integrationMatrixTestIds.litCounters,
					radiantId: 'lit-entry-radiant',
				})}
			</section>

			<section class="page-section" data-testid=${integrationMatrixTestIds.shellCounters}>
				<h2 class="section-title">Every counter inside every shell</h2>
				<div class="grid gap-4 lg:grid-cols-2 xl:grid-cols-4">
					${integrationMatrixShellCounterCases.map((item) =>
						eco.embed(
							{
								kita: KitaShell,
								lit: LitShell,
								react: ReactShell,
								'ecopages-jsx': EcopagesJsxShell,
							}[item.shell],
							{ id: item.shellId },
							IntegrationCounterGroup({ testId: item.testId, radiantId: item.radiantId }),
						),
					)}
				</div>
			</section>
		</div>` as unknown as EcoPagesElement,
});
