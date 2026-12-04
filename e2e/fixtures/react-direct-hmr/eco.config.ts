import { defineConfig } from '@ecopages/core/config';
import { kitajsPlugin } from '@ecopages/kitajs';
import { litPlugin } from '@ecopages/lit';
import { reactPlugin } from '@ecopages/react';

const artifactScope = process.env.ECOPAGES_E2E_ARTIFACT_SCOPE?.trim();

/**
 * @remarks
 * `explicitGraph` hydrates every React Page without a router, so an edit to a Page is applied by a direct HMR
 * render instead of a router reload. The Kita Pages render React Components as islands, and as static HTML.
 */
export default defineConfig({
	rootDir: import.meta.dirname,
	baseUrl: process.env.ECOPAGES_BASE_URL,
	distDir: artifactScope ? `dist-${artifactScope}` : 'dist',
	workDir: artifactScope ? `.eco-${artifactScope}` : '.eco',
	integrations: [kitajsPlugin(), litPlugin(), reactPlugin({ explicitGraph: true })],
});
