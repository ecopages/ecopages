import { eco } from '@ecopages/core';
import { ReactCounter } from '@/components/react-counter.react';
import { SolidCounter } from '@/components/solid-counter.solid';
import { SolidDisclosure } from '@/components/solid-disclosure.solid';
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
			<SolidCounter start={2} />
			<SolidDisclosure label="Show or hide the React counter">
				<div class="space-y-3">
					<p>Kita wrote this text. Solid keeps it and shows or hides it.</p>
					<ReactCounter />
				</div>
			</SolidDisclosure>
		</div>
	),
});
