import { createApp } from '@ecopages/core/create-app';
import { PartialSolid } from './src/components/partial-solid.solid.tsx';
import { LitCounter } from './src/components/lit-counter.lit.tsx';
import { StyledPartial } from './src/components/styled-partial.react.tsx';
import Notes from './src/pages/notes.html';

export const app = await createApp();

app.get('/partial-delivery/react', (ctx) => ctx.renderPartial(StyledPartial, {}));
app.get('/partial-delivery/solid', async (ctx) => ctx.json(await ctx.renderPartialData(PartialSolid, {})));
app.get('/partial-delivery/lit', (ctx) => ctx.renderPartial(LitCounter, { name: 'partial-lit-counter' }));

app.get('/partial-delivery/html', (ctx) => ctx.renderPartial(Notes, {}));

await app.start();
