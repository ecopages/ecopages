import { defineConfig } from '@ecopages/core/config';
import { ecopagesJsxPlugin } from '@ecopages/ecopages-jsx';
import { lightningCssProcessorPlugin } from '@ecopages/lightningcss-processor';
import { desktop, origin } from './src/lib/settings';

const desktopPolicy = [
	"default-src 'self'",
	"script-src 'self'",
	"style-src 'self' 'unsafe-inline'",
	"img-src 'self' data:",
	"frame-src 'none'",
	"object-src 'none'",
	"base-uri 'none'",
	"form-action 'self'",
];

const development = Boolean(process.env.WORKSPACE_DEV_READY_PATH);

if (development) {
	desktopPolicy.push(`connect-src 'self' ${origin.replace('http:', 'ws:')}`);
}

export default defineConfig({
	baseUrl: origin,
	defaultMetadata: { title: 'Workspace', description: 'A desktop workspace.' },
	headers: [
		{
			source: '/**',
			headers: {
				'X-Frame-Options': 'DENY',
				'X-Content-Type-Options': 'nosniff',
				...(desktop ? { 'Content-Security-Policy': desktopPolicy.join('; ') } : {}),
			},
		},
	],
	integrations: [ecopagesJsxPlugin()],
	processors: [lightningCssProcessorPlugin()],
});
