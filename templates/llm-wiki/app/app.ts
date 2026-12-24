import path from 'node:path';
import { redirect } from '@ecopages/core';
import { loadEcoPagesConfig } from '@ecopages/core/config';
import { createApp } from '@ecopages/core/create-app';
import { env } from './src/lib/env';
import { createMarkdownRoute } from './src/lib/md-response';
import { createSearchRoute, searchWiki } from './src/lib/search';
import { getWikiHomePath, getWikiMarkdown } from './src/lib/wiki';

/** The wiki pages, in the app's own folder: the server may start from another one. */
const contentRoot = path.join((await loadEcoPagesConfig()).absolutePaths.srcDir, 'content/wiki');
const app = await createApp();

const catalogRedirect = () => redirect('/', 307);
app.get('/wiki', catalogRedirect);
app.head('/wiki', catalogRedirect);

if (env.WIKI_HOME_SLUG) {
	const homeRedirect = async () => redirect(await getWikiHomePath(contentRoot), 307);
	app.get('/', homeRedirect);
	app.head('/', homeRedirect);
}

app.add(createSearchRoute('/api/search', (query, options) => searchWiki(query, { ...options, contentRoot })));
app.add(
	createMarkdownRoute({
		path: '/api/wiki/[...slug]',
		getMarkdown: (slug) => getWikiMarkdown(slug, contentRoot),
	}),
);

await app.start();
