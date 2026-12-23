import fs from 'node:fs';
import { freshConnection } from '../../../e2e/base-test.ts';
import path from 'node:path';
import { expect, test } from '../../../e2e/app-fixture';
import { trackHmrBatches } from '../../../e2e/utils/hmr';
import { waitForReactHydration } from '../../../e2e/utils/react-hydration';
import {
	HMR_MUTATION_ASSERT_TIMEOUT_MS,
	gotoPathSimple,
	requestGetAndWait,
	startEcopagesHmrConnectionWatch,
	watchForDocumentReload,
} from './test-support';

/** What each file a test edits held before, by absolute path, or `null` for a file the test creates. */
const originals = new Map<string, string | null>();
let saveAndAwaitBatch: ReturnType<typeof trackHmrBatches>;

test.beforeEach(({ page }) => {
	originals.clear();
	saveAndAwaitBatch = trackHmrBatches(page);
});

/** @remarks The worker's tests share one server, so the restore must not reach the page of the next test. */
test.afterEach(() => saveAndAwaitBatch(originals));

/** Reads a file the test is about to edit, which is restored after the test. */
function readEditedSource(file: string): string {
	const source = fs.readFileSync(file, 'utf8');
	originals.set(file, source);
	return source;
}

test('renders an edited content entry without a reload or restarting the dev server @hmr', async ({ page, app }) => {
	const postFile = path.join(app.dir, 'src/content/posts/first-post.mdx');
	const originalPost = readEditedSource(postFile);
	const hmrReady = startEcopagesHmrConnectionWatch(page);
	await gotoPathSimple(page, '/posts/first-post');
	await hmrReady;
	await expect(page.getByTestId('post-content-first-post')).toContainText('It verifies markdown rendering');
	await waitForReactHydration(page.getByTestId('post-content-first-post'));
	const expectNoReload = await watchForDocumentReload(page);

	fs.writeFileSync(postFile, originalPost.replace('It verifies markdown rendering', 'It re-renders edited content'));
	await expect(page.getByTestId('post-content-first-post')).toContainText('It re-renders edited content', {
		timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS,
	});
	await expectNoReload();

	await expect
		.poll(async () => (await requestGetAndWait(page.request, '/posts/first-post')).text(), {
			timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS,
		})
		.toContain('It re-renders edited content');
});

test('serves a content entry created while the dev server runs, and lists it on the collection Page @hmr', async ({
	page,
	app,
}) => {
	const createdFile = path.join(app.dir, 'src/content/posts/created-post.mdx');
	originals.set(createdFile, null);
	await gotoPathSimple(page, '/posts/first-post');
	await expect(page.getByTestId('post-link-second-post')).toBeVisible();
	await expect(page.getByTestId('post-link-created-post')).toHaveCount(0);

	fs.writeFileSync(
		createdFile,
		[
			'---',
			'title: "Created Post"',
			'description: "An entry created while the dev server runs"',
			'order: 3',
			'---',
			'',
			'<div data-testid="post-content-created-post">',
			'',
			'A post written after the dev server started.',
			'',
			'</div>',
			'',
		].join('\n'),
	);

	await expect
		.poll(async () => (await page.request.get('/posts/created-post', freshConnection)).text(), {
			timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS,
		})
		.toContain('data-testid="post-title">Created Post</h1>');
	await gotoPathSimple(page, '/posts/created-post');
	await expect(page.getByTestId('post-content-created-post')).toContainText(
		'A post written after the dev server started.',
	);
	await gotoPathSimple(page, '/posts/first-post');
	await waitForReactHydration(page.getByTestId('post-content-first-post'));
	await expect(page.getByTestId('post-link-created-post')).toBeVisible();
});

test('lists a content entry created while the dev server runs on the open collection Page, without a reload @hmr', async ({
	page,
	app,
}) => {
	const createdFile = path.join(app.dir, 'src/content/posts/live-created-post.mdx');
	originals.set(createdFile, null);
	const hmrReady = startEcopagesHmrConnectionWatch(page);
	await gotoPathSimple(page, '/posts/first-post');
	await hmrReady;
	await waitForReactHydration(page.getByTestId('post-content-first-post'));
	await expect(page.getByTestId('post-link-live-created-post')).toHaveCount(0);
	const expectNoReload = await watchForDocumentReload(page);

	fs.writeFileSync(
		createdFile,
		[
			'---',
			'title: "Live Created Post"',
			'description: "An entry created while the page is open"',
			'order: 4',
			'---',
			'',
			'A post written while the page is open.',
			'',
		].join('\n'),
	);

	await expect(page.getByTestId('post-link-live-created-post')).toBeVisible({
		timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS,
	});
	await expectNoReload();
});

/**
 * Marks the `React.lazy` type that renders the entry and returns whether it was already marked.
 *
 * @remarks
 * The reloaded Page is a new function type, so React replaces every DOM node below it either way.
 * Keeping the loaded entry means the Page renders the same resolved lazy type, which only the fiber shows.
 */
function markLazyEntryType(element: Element): boolean {
	type Fiber = { elementType?: { $$typeof?: symbol; __keptLazyEntry?: boolean }; return?: Fiber };
	const fiberKey = Object.keys(element).find((key) => key.startsWith('__reactFiber$'));
	let fiber = fiberKey ? (element as unknown as Record<string, Fiber | undefined>)[fiberKey] : undefined;
	while (fiber && fiber.elementType?.$$typeof !== Symbol.for('react.lazy')) fiber = fiber.return;
	const lazyType = fiber?.elementType;
	if (!lazyType) throw new Error('No React.lazy ancestor found for the entry');
	const wasMarked = lazyType.__keptLazyEntry === true;
	lazyType.__keptLazyEntry = true;
	return wasMarked;
}

test('HMR of a collection Page keeps the loaded entry without showing the fallback @hmr', async ({ page, app }) => {
	const pageFile = path.join(app.dir, 'src/pages/posts/[slug].react.tsx');
	const originalPage = readEditedSource(pageFile);
	await page.addInitScript(() => {
		const timeline = { fallbackShown: false };
		(window as Window & { __postPageHmr?: { fallbackShown: boolean } }).__postPageHmr = timeline;
		new MutationObserver(() => {
			if (document.querySelector('[data-testid="post-loading"]')) timeline.fallbackShown = true;
		}).observe(document.documentElement, { childList: true, subtree: true });
	});
	const hmrReady = startEcopagesHmrConnectionWatch(page);
	await gotoPathSimple(page, '/posts/first-post');
	await hmrReady;
	const postContent = page.getByTestId('post-content-first-post');
	await waitForReactHydration(postContent);
	const expectNoReload = await watchForDocumentReload(page);
	await postContent.evaluate(markLazyEntryType);

	fs.writeFileSync(pageFile, originalPage.replace('← Back to React Content', '← Back after Page HMR'));
	await expect(page.getByTestId('back-link')).toContainText('Back after Page HMR', {
		timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS,
	});
	await expect(postContent).toBeVisible();
	expect(await postContent.evaluate(markLazyEntryType)).toBe(true);
	expect(
		await page.evaluate(
			() => (window as Window & { __postPageHmr?: { fallbackShown: boolean } }).__postPageHmr?.fallbackShown,
		),
	).toBe(false);
	await expectNoReload();
});

test('a client navigation after a Page HMR edit keeps the Page module instance @hmr', async ({ page, app }) => {
	const pageFile = path.join(app.dir, 'src/pages/posts/[slug].react.tsx');
	const originalPage = readEditedSource(pageFile);
	await page.addInitScript(() => {
		const timeline = { fallbackShown: false };
		(window as Window & { __postPageHmr?: { fallbackShown: boolean } }).__postPageHmr = timeline;
		new MutationObserver(() => {
			if (document.querySelector('[data-testid="post-loading"]')) timeline.fallbackShown = true;
		}).observe(document, { childList: true, subtree: true });
	});
	const hmrReady = startEcopagesHmrConnectionWatch(page);
	await gotoPathSimple(page, '/posts/first-post');
	await hmrReady;
	await waitForReactHydration(page.getByTestId('post-content-first-post'));
	const expectNoReload = await watchForDocumentReload(page);

	fs.writeFileSync(pageFile, originalPage.replace('← Back to React Content', '← Back after Page HMR'));
	await expect(page.getByTestId('back-link')).toContainText('Back after Page HMR', {
		timeout: HMR_MUTATION_ASSERT_TIMEOUT_MS,
	});
	await waitForReactHydration(page.getByTestId('post-content-first-post'));
	await page.evaluate(() => {
		(window as Window & { __postPageHmr?: { fallbackShown: boolean } }).__postPageHmr!.fallbackShown = false;
	});

	await page.getByTestId('next-post-link').click();
	await expect(page.getByTestId('post-content-second-post')).toBeVisible();

	expect(
		await page.evaluate(
			() => (window as Window & { __postPageHmr?: { fallbackShown: boolean } }).__postPageHmr?.fallbackShown,
		),
		'a second Page module instance remounts the tree and shows the loading fallback',
	).toBe(false);
	await expectNoReload();
});
