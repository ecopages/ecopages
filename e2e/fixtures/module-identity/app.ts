import { eco } from '@ecopages/core';
import { createApp } from '@ecopages/core/create-app';
import { HttpError } from '@ecopages/core/errors';
import { getComponentRenderContext } from '@ecopages/core/integration';
import { describeCore } from './src/lib/core-identity.server';
import { describeState } from './src/lib/state.server';
import { renderBarrelView, renderSharedView } from './src/handlers/views';

export const app = await createApp();

app.get('/explicit', ({ response }) => response.json(describeState('explicit', HttpError)));
app.get('/explicit-core', ({ response }) => response.json(describeCore(eco, getComponentRenderContext)));
app.get('/handler-view', renderSharedView);
app.get('/barrel-handler', renderBarrelView);

await app.start();
