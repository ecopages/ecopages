import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { ReactCounter } from '@/components/react-counter.react';
import { SolidCounter } from '@/components/solid-counter.solid';
import { SolidDisclosure } from '@/components/solid-disclosure.solid';
import { SolidWaitingCounter } from '@/components/solid-waiting-counter.solid';
import { getPageTestId } from '@/data/primary-links';
import { BaseLayout } from '@/layouts/base-layout';

export default eco.page({
	layout: BaseLayout,
	metadata: () => ({ title: 'Solid islands', description: 'Solid Components on a Kita Page.' }),
	render: () => (
		<div class="page" data-testid={getPageTestId('/solid-island')}>
			<header class="page-header">
				<h1 class="page-title">Solid islands</h1>
				<p class="page-lead">Kita renders this Page. Solid runs the counter and the panel.</p>
			</header>
			<EcoEmbed component={SolidCounter} props={{ start: 2 }} />
			<EcoEmbed component={SolidDisclosure} props={{ label: 'Show or hide the React counter' }}>
				<div class="space-y-3">
					<p>Kita wrote this text. Solid keeps it and shows or hides it.</p>
					<EcoEmbed component={ReactCounter} props={{}} />
				</div>
			</EcoEmbed>
			<p class="page-lead">The code of this counter loads when you point at it or focus it.</p>
			<EcoEmbed component={SolidWaitingCounter} props={{}} />
		</div>
	),
});
