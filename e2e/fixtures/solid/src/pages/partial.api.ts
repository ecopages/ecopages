import { defineGet } from '@ecopages/core';
import { CounterIsland } from '../components/counter.solid.tsx';

export const GET = defineGet({
	handler: (context) => context.renderPartial(CounterIsland, { name: 'partial', start: 2 }),
});
