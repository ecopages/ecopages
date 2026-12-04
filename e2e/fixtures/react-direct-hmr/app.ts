import { createApp } from '@ecopages/core/create-app';
import BadgeView from './src/views/badge-view.kita.tsx';

export const app = await createApp();

app.get('/badge-view', (ctx) => ctx.render(BadgeView));

await app.start();
