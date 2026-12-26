import { defineConfig } from '@ecopages/core/config';
import { kitajsPlugin } from '@ecopages/kitajs';
import { reactPlugin } from '@ecopages/react';
import { ecoRouter } from '@ecopages/react-router';

const artifactScope = process.env.ECOPAGES_E2E_ARTIFACT_SCOPE?.trim();
const router = process.env.ECOPAGES_E2E_REACT_ROUTER === 'true' ? ecoRouter() : undefined;

/**
 * @remarks
 * Only one of the projects sets a router, so `hydratePages` hydrates the Pages of the others.
 */
export default defineConfig({
	rootDir: import.meta.dirname,
	distDir: artifactScope ? `dist-${artifactScope}` : 'dist',
	workDir: artifactScope ? `.eco-${artifactScope}` : '.eco',
	integrations: [kitajsPlugin(), reactPlugin({ extensions: ['.react.tsx'], hydratePages: true, router })],
});
