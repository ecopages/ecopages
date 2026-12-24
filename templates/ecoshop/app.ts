import { createApp } from '@ecopages/core/create-app';
import * as agents from './src/handlers/agents.server';

const app = await createApp();

/**
 * The documents agents read, declared as Explicit Routes so one handlers module serves them all. Endpoint files could
 * answer these URLs too.
 */
await app
	.get('/llms.txt', agents.llmsTxtHandler)
	.get('/products/:handle.md', agents.productMarkdownHandler)
	.get('/.well-known/ucp', agents.ucpProfileHandler)
	.start();
