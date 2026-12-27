import { defineConfig } from '@ecopages/core/config';
import { kitajsPlugin } from '@ecopages/kitajs';
import { reactPlugin } from '@ecopages/react';
import { ecoRouter } from '@ecopages/react-router';

export default defineConfig({
	/** Trusted by the app's own routes, and still no caller of a server function. */
	csrf: { trustedOrigins: ['https://partner.test'] },
	integrations: [
		kitajsPlugin(),
		reactPlugin({
			router: process.env.DEMO_ROUTER === 'off' ? undefined : ecoRouter(),
			experimental: { serverComponents: { timeoutMs: 3000 } },
		}),
	],
});
