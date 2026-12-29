import { defineConfig } from '@ecopages/core/config';
import { kitajsPlugin } from '@ecopages/kitajs';
import { reactPlugin } from '@ecopages/react';

export default defineConfig({
	/** Trusted by the app's own routes, and still no caller of a server function. */
	csrf: { trustedOrigins: ['https://partner.test'] },
	integrations: [
		kitajsPlugin(),
		reactPlugin({
			hydratePages: process.env.DEMO_ROUTER !== 'off',
			experimental: { serverComponents: { timeoutMs: 3000 } },
		}),
	],
});
