import { brotliCompressSync } from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { ecopagesDevRecords, ecopagesDocsRecords } from './ecopages-docs.test-support.ts';
import { miniSearchProvider } from './minisearch.ts';
import type { SearchIndex } from './types.ts';

type QueryKind = 'keyword' | 'typo' | 'natural';

type Query = { query: string; kind: QueryKind; expect: readonly string[] };

type Scores = Record<QueryKind, { top1: number; top5: number }>;

/**
 * The query set of the search proof of concept that picked MiniSearch, whose baseline the scores below are held
 * to: page-level answers, written with knowledge of the corpus, so the scores are directional.
 */
const DOCS_QUERIES: readonly Query[] = [
	{ query: 'websocket', kind: 'keyword', expect: ['/docs/server/websockets'] },
	{ query: 'sitemap exclude', kind: 'keyword', expect: ['/docs/core/sitemap'] },
	{ query: 'defineGet', kind: 'keyword', expect: ['/docs/server/define-handlers', '/docs/server/endpoint-files'] },
	{ query: 'revalidate cache', kind: 'keyword', expect: ['/docs/server/caching'] },
	{
		query: 'tailwind',
		kind: 'keyword',
		expect: ['/docs/ecosystem/lightningcss-processor', '/docs/ecosystem/postcss-processor'],
	},
	{ query: 'mermaid', kind: 'keyword', expect: ['/docs/recipes/diagrams'] },
	{ query: 'eco.html', kind: 'keyword', expect: ['/docs/core/includes', '/docs/reference/eco-namespace'] },
	{ query: 'view transitions', kind: 'keyword', expect: ['/docs/ecosystem/browser-router'] },
	{ query: 'hydration island', kind: 'keyword', expect: ['/docs/core/island-hosts'] },
	{ query: 'lit ssr', kind: 'keyword', expect: ['/docs/integrations/lit'] },
	{ query: 'websokets', kind: 'typo', expect: ['/docs/server/websockets'] },
	{ query: 'deplyment', kind: 'typo', expect: ['/docs/reference/deployment'] },
	{
		query: 'how do I put my site on a static host',
		kind: 'natural',
		expect: ['/docs/reference/deployment', '/docs/core/build-and-host'],
	},
	{ query: 'keep the page fresh without rebuilding everything', kind: 'natural', expect: ['/docs/server/caching'] },
	{ query: 'share data between middleware and the page', kind: 'natural', expect: ['/docs/core/request-locals'] },
	{ query: 'real-time messages between browser and server', kind: 'natural', expect: ['/docs/server/websockets'] },
	{
		query: 'navigate without full page reload',
		kind: 'natural',
		expect: ['/docs/ecosystem/browser-router', '/docs/ecosystem/react-router'],
	},
	{ query: 'draw flowcharts in my docs', kind: 'natural', expect: ['/docs/recipes/diagrams'] },
	{ query: 'only logged in users can see a page', kind: 'natural', expect: ['/docs/recipes/auth-gate'] },
	{ query: 'resize and optimise pictures', kind: 'natural', expect: ['/docs/ecosystem/image-processor'] },
	{
		query: 'write my own plugin to transform files',
		kind: 'natural',
		expect: ['/docs/plugins/custom-processor', '/docs/plugins/source-transforms'],
	},
	{
		query: 'add a json endpoint',
		kind: 'natural',
		expect: ['/docs/server/api-handlers', '/docs/server/endpoint-files', '/docs/server/define-handlers'],
	},
	{ query: 'changes show up in the browser instantly while I code', kind: 'natural', expect: ['/docs/core/hmr'] },
	{ query: 'use react components', kind: 'natural', expect: ['/docs/integrations/react'] },
];

/**
 * The query set of the developer pages: what a maintainer types, from page titles and the first sentence of their
 * descriptions, so the developer index can fail on its own.
 */
const DEV_QUERIES: readonly Query[] = [
	{ query: 'build pipeline', kind: 'keyword', expect: ['/dev/build-pipeline'] },
	{ query: 'module loading', kind: 'keyword', expect: ['/dev/module-loading'] },
	{ query: 'content processor', kind: 'keyword', expect: ['/dev/content-processor'] },
	{ query: 'plugin pipeline', kind: 'keyword', expect: ['/dev/plugin-pipeline'] },
	{ query: 'browser router', kind: 'keyword', expect: ['/dev/browser-router'] },
	{ query: 'hmr strategies', kind: 'keyword', expect: ['/dev/hmr-strategies'] },
	{ query: 'route rendering', kind: 'keyword', expect: ['/dev/route-rendering'] },
	{ query: 'hydrtion', kind: 'typo', expect: ['/dev/islands-hydration'] },
	{ query: 'how are builds scheduled and deduplicated', kind: 'natural', expect: ['/dev/build-queue'] },
	{ query: 'how a matched route becomes HTML', kind: 'natural', expect: ['/dev/route-rendering'] },
	{ query: 'which strategy handles a changed file', kind: 'natural', expect: ['/dev/hmr-strategies'] },
	{ query: 'how does the dev server compile a module on request', kind: 'natural', expect: ['/dev/dev-server'] },
	{ query: 'what is the smallest integration', kind: 'natural', expect: ['/dev/kita'] },
];

/**
 * The scores each index must keep: hits at rank 1 and in the top 5 pages. The docs index holds what the search tuning
 * reached, past the proof of concept's 8, 2 and 4 hits at rank 1.
 */
const DOCS_EXPECTED: Scores = {
	keyword: { top1: 9, top5: 10 },
	typo: { top1: 2, top5: 2 },
	natural: { top1: 6, top5: 10 },
};
const DEV_EXPECTED: Scores = {
	keyword: { top1: 7, top5: 7 },
	typo: { top1: 1, top5: 1 },
	natural: { top1: 4, top5: 5 },
};

/**
 * The rank, from 0, of the first expected page among the distinct pages of the hits, or -1 past the fifth. A hit's URL
 * is compared without the trailing slash its page format gives it.
 */
function pageRank(index: SearchIndex, query: string, expected: readonly string[]): number {
	const pages = [...new Set(index.search(query).map((hit) => hit.url.replace(/\/$/u, '')))].slice(0, 5);
	return pages.findIndex((page) => expected.includes(page));
}

/**
 * @remarks
 * Each collection has an index of its own, so each is scored on its own query set. Run with `--silent=false` to print
 * the tables: `pnpm vitest run --project shared-core --silent=false
 * packages/docs-kit/src/search/minisearch.ranking.test.ts`.
 */
describe.each([
	['the Ecopages docs', ecopagesDocsRecords, DOCS_QUERIES, DOCS_EXPECTED],
	['the Ecopages developer pages', ecopagesDevRecords, DEV_QUERIES, DEV_EXPECTED],
])('the ranking of the MiniSearch index on %s', (_corpus, records, queries, expected) => {
	let content = '';
	let index: SearchIndex;

	beforeAll(async () => {
		content = miniSearchProvider.write(await records());
		index = miniSearchProvider.load(content);
	});

	it('keeps the hits at rank 1 and in the top 5 the tuning reached', () => {
		const scores = Object.fromEntries(
			Object.keys(expected).map((kind) => [kind, { top1: 0, top5: 0, total: 0 }]),
		) as Record<QueryKind, { top1: number; top5: number; total: number }>;
		const misses: string[] = [];
		for (const { query, kind, expect: pages } of queries) {
			const rank = pageRank(index, query, pages);
			scores[kind].total++;
			if (rank === 0) scores[kind].top1++;
			if (rank >= 0) scores[kind].top5++;
			if (rank !== 0) misses.push(`${query} (${rank < 0 ? 'not in top 5' : `rank ${rank + 1}`})`);
		}
		const size = brotliCompressSync(content).length;
		console.log(
			[
				`index ${(content.length / 1024).toFixed(1)} KiB, ${(size / 1024).toFixed(1)} KiB brotli`,
				'| Kind | hit@1 | hit@5 | expected hit@1 | expected hit@5 |',
				'| --- | --- | --- | --- | --- |',
				...Object.entries(scores).map(
					([kind, { top1, top5, total }]) =>
						`| ${kind} | ${top1}/${total} | ${top5}/${total} | ${expected[kind as QueryKind].top1} | ${expected[kind as QueryKind].top5} |`,
				),
				`not first: ${misses.join('; ')}`,
			].join('\n'),
		);

		for (const kind of Object.keys(expected) as QueryKind[]) {
			expect(scores[kind].top1, `${kind} hit@1`).toBeGreaterThanOrEqual(expected[kind].top1);
			expect(scores[kind].top5, `${kind} hit@5`).toBeGreaterThanOrEqual(expected[kind].top5);
		}
	});
});
