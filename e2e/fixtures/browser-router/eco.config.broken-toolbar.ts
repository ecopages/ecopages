import { writeFileSync } from 'node:fs';
import { defineConfig } from '@ecopages/core/config';
import config from './eco.config.ts';

writeFileSync(new URL('./broken-toolbar.mjs', import.meta.url), 'export const brokenToolbar = ;\n');

export default defineConfig({
	...config,
	devToolbar: { package: '@ecopages/e2e-browser-router-app/broken-toolbar' },
});
