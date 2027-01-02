import { defineConfig } from '@ecopages/core/config';
import { devToolbar } from '@ecopages/dev-toolbar/config';
import { kitajsPlugin } from '@ecopages/kitajs';
import { mdxPlugin } from '@ecopages/mdx';

export default defineConfig({
	rootDir: import.meta.dirname,
	build: { inlineStylesheets: 'never' },
	baseUrl: process.env.ECOPAGES_BASE_URL,
	devToolbar: devToolbar(),
	integrations: [
		kitajsPlugin(),
		mdxPlugin({
			compilerOptions: {
				jsxImportSource: '@kitajs/html',
			},
		}),
	],
});
