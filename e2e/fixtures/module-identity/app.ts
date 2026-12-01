import { createApp } from '@ecopages/core/create-app';
import { HttpError } from '@ecopages/core/errors';
import { describeState, publishAppStore } from './src/lib/state.server';
import { renderBarrelView, renderSharedView } from './src/handlers/views';

publishAppStore(HttpError);

export const app = await createApp();

app.get('/explicit', ({ response }) => response.json(describeState('explicit', HttpError)));
app.get('/handler-view', renderSharedView);
app.get('/barrel-handler', renderBarrelView);

await app.start();
