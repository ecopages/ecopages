import { createApp } from '@ecopages/core/create-app';
import { EagerLazyIsland } from './src/components/lazy-island.solid.tsx';
import { LitCounter } from './src/components/lit-counter.lit.tsx';
import { StyledPartial } from './src/components/styled-partial.react.tsx';

export const app = await createApp();

app.get('/partial-delivery/react', (ctx) => ctx.renderPartial(StyledPartial, {}));
app.get('/partial-delivery/solid', async (ctx) => ctx.json(await ctx.renderPartialData(EagerLazyIsland, {})));
app.get('/partial-delivery/lit', (ctx) => ctx.renderPartial(LitCounter, { name: 'partial-lit-counter' }));

await app.start();
