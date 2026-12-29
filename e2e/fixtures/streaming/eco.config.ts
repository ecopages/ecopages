import { defineConfig } from '@ecopages/core/config';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
import { litPlugin } from '@ecopages/lit';
import { reactPlugin } from '@ecopages/react';
import { streamingPlugin } from './integration/streaming.plugin.ts';

const artifactScope = process.env.ECOPAGES_E2E_ARTIFACT_SCOPE?.trim();

export default defineConfig({
	rootDir: import.meta.dirname,
	distDir: artifactScope ? `dist-${artifactScope}` : 'dist',
	workDir: artifactScope ? `.eco-${artifactScope}` : '.eco',
	integrations: [
		streamingPlugin(),
		litPlugin(),
		reactPlugin({ extensions: ['.react.tsx'], hydratePages: false }),
		ecopagesJsxPlugin({ extensions: ['.ejsx.tsx'] }),
	],
});
