import { createApp } from '@ecopages/core/create-app';
import SummaryView from './src/views/summary.stream.ts';

export const app = await createApp();

app.get('/summary', (ctx) => ctx.render(SummaryView));

await app.start();
