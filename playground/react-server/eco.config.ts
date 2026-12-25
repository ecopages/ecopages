import { defineConfig } from '@ecopages/core/config';
import { reactPlugin } from '@ecopages/react';
import { ecoRouter } from '@ecopages/react-router';
import { serverComponents } from '@ecopages/react-server/plugin';

export default defineConfig({
	/** Trusted by the app's own routes, and still no caller of a server function. */
	csrf: { trustedOrigins: ['https://partner.test'] },
	integrations: [
		reactPlugin({
			router: process.env.DEMO_ROUTER === 'off' ? undefined : ecoRouter(),
			serverComponents: serverComponents({ functions: { timeoutMs: 3000 } }),
		}),
	],
});
