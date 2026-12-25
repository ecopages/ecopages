import { defineConfig } from '@ecopages/core/config';
import { reactPlugin } from '@ecopages/react';
import { ecoRouter } from '@ecopages/react-router';
import { serverComponents } from '@ecopages/react-server/plugin';

export default defineConfig({
	integrations: [
		reactPlugin({
			router: process.env.DEMO_ROUTER === 'off' ? undefined : ecoRouter(),
			serverComponents: serverComponents({ functions: { timeoutMs: 3000 } }),
		}),
	],
});
