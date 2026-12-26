import { eco } from '@ecopages/core';
import { EcoEmbed } from '@ecopages/kitajs/eco-embed';
import { LoadedActions, WaitingActions } from '../components/actions.react.tsx';
import { InteractionIsland } from '../components/interaction-island.react.tsx';
import { Island } from '../components/island.react.tsx';
import { SearchIsland } from '../components/search-island.react.tsx';

/** Islands to click before their scripts run. */
export default eco.page({
	dependencies: { components: [InteractionIsland, Island, LoadedActions, SearchIsland, WaitingActions] },
	metadata: () => ({ title: 'early', description: 'early' }),
	render: () => (
		<main>
			<h1>early</h1>
			<EcoEmbed component={InteractionIsland} props={{ name: 'early-waiting' }} />
			<EcoEmbed component={InteractionIsland} props={{ name: 'early-untouched' }} />
			<EcoEmbed component={Island} props={{ name: 'early-loaded' }} />
			<EcoEmbed component={WaitingActions} props={{ name: 'waiting-actions' }} />
			<EcoEmbed component={LoadedActions} props={{ name: 'loaded-actions' }} />
			<EcoEmbed component={SearchIsland} props={{ name: 'early-search' }} />
		</main>
	),
});
