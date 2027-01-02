import { defineConfig } from '@ecopages/core/config';
import { kitajsPlugin } from '@ecopages/kitajs';

const artifactScope = process.env.ECOPAGES_E2E_ARTIFACT_SCOPE?.trim();

export default defineConfig({
	rootDir: import.meta.dirname,
	build: { inlineStylesheets: 'never' },
	baseUrl: process.env.ECOPAGES_BASE_URL,
	basePath: '/sub',
	distDir: artifactScope ? `dist-${artifactScope}` : 'dist',
	workDir: artifactScope ? `.eco-${artifactScope}` : '.eco',
	sitemap: { enabled: true },
	robotsTxt: { preferences: { '*': ['/private'] } },
	headers: [{ source: '/assets/**', headers: { 'X-Site-Asset': 'yes' } }],
	integrations: [kitajsPlugin()],
});
