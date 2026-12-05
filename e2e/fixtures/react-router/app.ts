import { createApp } from '@ecopages/core/create-app';

export const app = await createApp();

app.get('/health', ({ response }) => response.json({ ok: true }));

await app.start();
