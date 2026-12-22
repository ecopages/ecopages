import { defineIntegration } from '@ecopages/core/integration/build';
import { createServeIntegration } from './streaming.serve.ts';

export const streamingPlugin = defineIntegration({
	module: '@ecopages/e2e-streaming-app/serve',
	createServeIntegration,
});
