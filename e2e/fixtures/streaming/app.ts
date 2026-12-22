import { createApp } from '@ecopages/core/create-app';
import { contentSecurityPolicy } from './src/lib/content-security-policy.ts';
import SummaryView from './src/views/summary.stream.ts';

export const app = await createApp();

app.get('/summary', (ctx) => ctx.render(SummaryView)).get('/summary-nonce', (ctx) => ctx.render(SummaryView), {
	middleware: [contentSecurityPolicy],
});

await app.start();
