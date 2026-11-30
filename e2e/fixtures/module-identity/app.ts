import { createApp } from '@ecopages/core/create-app';
import { describeState, publishAppStore } from './src/lib/state.server';

publishAppStore();

export const app = await createApp();

app.get('/explicit', ({ response }) => response.json(describeState('explicit')));

await app.start();
