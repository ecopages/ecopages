import { defineConfig } from '@ecopages/core/config';
import { reactPlugin } from '@ecopages/react';
import { ecoRouter } from '@ecopages/react-router';

/** The router is what makes every React Page hydrate. */
export default defineConfig({
	integrations: [reactPlugin({ router: ecoRouter() })],
});
