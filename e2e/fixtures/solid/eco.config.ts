import { defineConfig } from '@ecopages/core/config';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
import { kitajsPlugin } from '@ecopages/kitajs';
import { litPlugin } from '@ecopages/lit';
import { reactPlugin } from '@ecopages/react';
import { solidPlugin } from '@ecopages/solid';

const artifactScope = process.env.ECOPAGES_E2E_ARTIFACT_SCOPE?.trim();

export default defineConfig({
	rootDir: import.meta.dirname,
	build: { inlineStylesheets: 'never' },
	distDir: artifactScope ? `dist-${artifactScope}` : 'dist',
	workDir: artifactScope ? `.eco-${artifactScope}` : '.eco',
	integrations: [
		kitajsPlugin(),
		reactPlugin({ extensions: ['.react.tsx'] }),
		ecopagesJsxPlugin({ extensions: ['.eco.tsx'] }),
		litPlugin(),
		solidPlugin({
			extensions: ['.solid.tsx'],
			hydratePages: process.env.ECOPAGES_E2E_SOLID_STATIC_PAGES !== 'true',
		}),
	],
});
