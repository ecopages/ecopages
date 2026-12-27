import { anyone } from '@ecopages/core';
import { serverComponent } from '@ecopages/react/server';
import { z } from 'zod';
import { RefreshButton } from '../controls/refresh-button';
import { ClientCard, ElementCard, LateCard, WrappedCard } from './lazy/components';

/** Set by the first refresh, so a later render shows one Component more. */
let refreshed = false;

export const LazyPart = serverComponent({
	input: z.object({}),
	refresh: {
		middleware: [anyone],
		check: () => void (refreshed = true),
	},
	render: () => (
		<section data-testid="lazy-part">
			<WrappedCard />
			<ElementCard />
			<ClientCard />
			{refreshed ? <LateCard /> : null}
			<RefreshButton />
		</section>
	),
});
