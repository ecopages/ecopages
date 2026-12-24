import { createApp } from '@ecopages/core/create-app';
import * as auth from './src/handlers/auth.server';
import { closeDatabase } from './src/lib/db.server';

const app = await createApp();

await app
	.onStop(closeDatabase)
	.get('/api/auth/*', auth.authHandler)
	.post('/api/auth/*', auth.authHandler)
	.put('/api/auth/*', auth.authHandler)
	.delete('/api/auth/*', auth.authHandler)
	.options('/api/auth/*', auth.authHandler)
	.start();
