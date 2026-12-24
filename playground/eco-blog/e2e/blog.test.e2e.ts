import http from 'node:http';
import type { APIRequestContext, Page } from '@playwright/test';
import { expect, pageRequest, test } from '../../../e2e/base-test.ts';

/** What a browser sends with a form post from the site's own page. */
const formPostHeaders = { 'Sec-Fetch-Site': 'same-origin' };

async function signIn(page: Page) {
	await page.goto('/login');
	await page.getByLabel('Email').fill('admin@test.com');
	await page.getByLabel('Password').fill('password');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page).toHaveURL(/\/admin\/?$/);
}

async function findPostId(page: Page, postSlug: string) {
	await page.goto('/admin');
	const href = await page
		.locator('tr', { hasText: postSlug })
		.locator('a[href^="/admin/posts/"]')
		.getAttribute('href');
	return Number(href?.match(/\/admin\/posts\/(\d+)/u)?.[1]);
}

/** Signs up another author, whose session `request` then keeps. Better Auth accepts the call only with an `Origin`. */
async function signUp(request: APIRequestContext, origin: string) {
	const response = await request.post('/api/auth/sign-up/email', {
		data: { name: 'Other Author', email: `other-${Date.now()}@test.com`, password: 'password' },
		headers: { ...formPostHeaders, Origin: origin },
	});
	expect(response.status()).toBe(200);
}

const PIXEL_PNG = Buffer.from(
	'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
	'base64',
);

test.describe('Public blog', () => {
	test('lists the seeded posts and opens one', async ({ page }) => {
		await page.goto('/');
		const firstPost = page.locator('.post-card__link').first();
		const title = (await firstPost.textContent())?.trim() ?? '';

		await firstPost.click();

		await expect(page).toHaveURL(/\/posts\/[a-z0-9-]+\/?$/);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(title);
	});

	test('answers 404 for an unknown post', async ({ request }) => {
		expect((await request.get('/posts/no-such-post')).status()).toBe(404);
	});

	test('sends a signed-out visitor from the admin to the login page', async ({ page }) => {
		await page.goto('/admin');
		await expect(page).toHaveURL(/\/login\/?$/);
	});

	test('rejects an admin write without a session', async ({ request }) => {
		const response = await request.post('/api/posts', {
			form: { title: 'x' },
			headers: formPostHeaders,
			maxRedirects: 0,
		});
		expect(response.status()).toBe(303);
		expect(response.headers().location).toMatch(/\/login\/$/);
	});
});

test.describe('Archive and feed', () => {
	test('pages older posts nine at a time', async ({ page, request }) => {
		await page.goto('/');
		await expect(page.locator('.post-card')).toHaveCount(9);
		await page.getByRole('link', { name: 'Older posts' }).click();

		await expect(page).toHaveURL(/\/page\/2\/?$/);
		await expect(page.getByRole('heading', { level: 1, name: 'Older posts' })).toBeVisible();
		await expect(page.locator('.post-card').first()).toBeVisible();
		expect((await request.get('/page/99')).status()).toBe(404);
	});

	test('serves the latest posts as a well-formed RSS feed', async ({ page, request }) => {
		const response = await request.get('/feed.xml');
		expect(response.headers()['content-type']).toContain('application/rss+xml');
		const xml = await response.text();

		await page.goto('/');
		const parsed = await page.evaluate((source) => {
			const doc = new DOMParser().parseFromString(source, 'application/xml');
			return { error: doc.querySelector('parsererror') !== null, items: doc.querySelectorAll('item').length };
		}, xml);
		expect(parsed.error).toBe(false);
		expect(parsed.items).toBeGreaterThanOrEqual(9);
		await expect(page.locator('link[rel="alternate"][type="application/rss+xml"]')).toHaveAttribute(
			'href',
			'/feed.xml',
		);
	});
});

test.describe.serial('Admin', () => {
	const slug = `e2e-${Date.now()}`;
	let page: Page;

	test.beforeAll(async ({ browser }) => {
		const context = await browser.newContext();
		page = await context.newPage();
		await signIn(page);
	});

	test.afterAll(async () => {
		await page.context().close();
	});

	test('creates a post that the home page lists at once to a browser that has already opened it', async () => {
		await page.goto('/');
		await expect(page.locator('.post-card')).toHaveCount(9);
		await page.goto('/admin/new');
		await page.getByLabel('Title').fill(`Written in e2e ${slug}`);
		await page.getByLabel('Slug').fill(slug);
		await page.locator('.ProseMirror').click();
		await page.keyboard.type('Hello from the e2e suite.');
		await page.getByRole('button', { name: 'Publish post' }).click();

		await expect(page).toHaveURL(/\/admin\/?$/);
		await page.goto('/');
		await expect(page.getByRole('link', { name: `Written in e2e ${slug}` })).toBeVisible();
		await page.goto(`/posts/${slug}`);
		await expect(page.getByText('Hello from the e2e suite.')).toBeVisible();
	});

	test('edits the post', async () => {
		await page.goto('/admin');
		await page.locator('tr', { hasText: slug }).getByRole('link', { name: /^Edit/ }).click();
		await page.getByLabel('Title').fill(`Edited in e2e ${slug}`);
		await page.getByRole('button', { name: 'Update post' }).click();

		await expect(page).toHaveURL(/\/admin\/?$/);
		await page.goto(`/posts/${slug}`);
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(`Edited in e2e ${slug}`);
	});

	test('renders a post body as Markdown without running HTML from it', async () => {
		const unsafeSlug = `${slug}-unsafe`;
		await pageRequest(page).post('/api/posts', {
			headers: formPostHeaders,
			form: {
				title: 'Unsafe body',
				slug: unsafeSlug,
				content:
					'# Heading\n\n<script>window.__injected = true</script>\n\n[bad](javascript:alert(1)) [good](https://ecopages.app)',
			},
			maxRedirects: 0,
		});

		await page.goto(`/posts/${unsafeSlug}`);
		await expect(page.getByRole('heading', { level: 2, name: 'Heading' })).toBeVisible();
		await expect(page.getByText('<script>window.__injected = true</script>')).toBeVisible();
		expect(
			await page.evaluate(() => 'window.__injected' in window && (window as { __injected?: boolean }).__injected),
		).toBeFalsy();
		await expect(page.getByRole('link', { name: 'good' })).toHaveAttribute('href', 'https://ecopages.app');
		await expect(page.locator('.post__body a', { hasText: 'bad' })).not.toHaveAttribute('href', /.*/);

		await pageRequest(page).post(`/api/posts/${await findPostId(page, unsafeSlug)}/delete`, {
			headers: formPostHeaders,
			maxRedirects: 0,
		});
	});

	test('keeps a draft out of the blog until it is published', async () => {
		const draftSlug = `${slug}-draft`;
		await page.goto('/admin/new');
		await page.getByLabel('Title').fill(`Draft in e2e ${draftSlug}`);
		await page.getByLabel('Slug').fill(draftSlug);
		await page.getByRole('button', { name: 'Save draft' }).click();

		await expect(page).toHaveURL(/\/admin\/?$/);
		await expect(page.locator('tr', { hasText: draftSlug }).getByText('Draft', { exact: true })).toBeVisible();
		expect((await pageRequest(page).get(`/posts/${draftSlug}`)).status()).toBe(404);
		expect(await (await pageRequest(page).get('/feed.xml')).text()).not.toContain(draftSlug);

		await page.locator('tr', { hasText: draftSlug }).getByRole('link', { name: /^Edit/ }).click();
		await page.getByRole('button', { name: 'Publish post' }).click();
		await expect(page).toHaveURL(/\/admin\/?$/);
		expect((await pageRequest(page).get(`/posts/${draftSlug}`)).status()).toBe(200);

		await pageRequest(page).post(`/api/posts/${await findPostId(page, draftSlug)}/delete`, {
			headers: formPostHeaders,
			maxRedirects: 0,
		});
	});

	test('keeps an author away from the posts of another author', async ({ request }) => {
		const id = await findPostId(page, slug);
		await signUp(request, new URL(page.url()).origin);

		expect(await (await request.get('/admin')).text()).not.toContain(slug);
		expect((await request.get(`/admin/posts/${id}`)).status()).toBe(404);
		const edit = await request.post(`/api/posts/${id}`, {
			form: { title: 'Taken over', slug, content: 'x' },
			headers: formPostHeaders,
			maxRedirects: 0,
		});
		expect(edit.status()).toBe(404);
		const remove = await request.post(`/api/posts/${id}/delete`, { headers: formPostHeaders, maxRedirects: 0 });
		expect(remove.status()).toBe(404);
		expect(await (await request.get(`/posts/${slug}`)).text()).not.toContain('Taken over');
	});

	test('says that a slug is taken and keeps what was written', async () => {
		await page.goto('/admin/new');
		await page.getByLabel('Title').fill('Second post');
		await page.getByLabel('Slug').fill(slug);
		await page.getByRole('button', { name: 'Publish post' }).click();

		await expect(page.getByRole('alert')).toContainText(`already uses the slug "${slug}"`);
		await expect(page.getByLabel('Title')).toHaveValue('Second post');
	});

	test('keeps the post and says to sign in again when the session has expired', async () => {
		await page.goto('/admin/new');
		await page.getByLabel('Title').fill('Written while signed out');
		await page.locator('.ProseMirror').click();
		await page.keyboard.type('A long text.');
		await page.context().clearCookies();
		await page.getByRole('button', { name: 'Save draft' }).click();

		await expect(page.getByRole('alert')).toContainText('You are signed out.');
		await expect(page.getByLabel('Title')).toHaveValue('Written while signed out');
		await expect(page.locator('.ProseMirror')).toContainText('A long text.');

		const otherTab = await page.context().newPage();
		await signIn(otherTab);
		await otherTab.close();
		await page.getByRole('button', { name: 'Save draft' }).click();
		await expect(page).toHaveURL(/\/admin\/?$/);
		await pageRequest(page).post(`/api/posts/${await findPostId(page, 'Written while signed out')}/delete`, {
			headers: formPostHeaders,
			maxRedirects: 0,
		});
	});

	test('says to sign in again when the session has expired before an image is inserted', async () => {
		await page.goto('/admin/new');
		await page.locator('.ProseMirror').click();
		await page.keyboard.type('Text around an image.');
		await page.context().clearCookies();
		const chooser = page.waitForEvent('filechooser');
		await page.getByRole('button', { name: 'Insert image' }).click();
		await (await chooser).setFiles({ name: 'pixel.png', mimeType: 'image/png', buffer: PIXEL_PNG });

		await expect(page.locator('radiant-editor')).toContainText('You are signed out.');
		await expect(page.locator('.ProseMirror')).toContainText('Text around an image.');
		await signIn(page);
	});

	test('says that an image is too large and keeps the text', async () => {
		await page.goto('/admin/new');
		await page.locator('.ProseMirror').click();
		await page.keyboard.type('Text around an image.');
		const chooser = page.waitForEvent('filechooser');
		await page.getByRole('button', { name: 'Insert image' }).click();
		await (
			await chooser
		).setFiles({
			name: 'large.png',
			mimeType: 'image/png',
			buffer: Buffer.alloc(11 * 1024 * 1024),
		});

		await expect(page.locator('radiant-editor')).toContainText('The image is larger than 10 MB.');
		await expect(page.locator('.ProseMirror')).toContainText('Text around an image.');
	});

	test('refuses an upload over the limit before its body arrives', async () => {
		const cookies = await page.context().cookies();
		const status = await new Promise<number | undefined>((resolve, reject) => {
			const upload = http.request(new URL('/api/upload', page.url()), {
				method: 'POST',
				headers: {
					...formPostHeaders,
					Cookie: cookies.map(({ name, value }) => `${name}=${value}`).join('; '),
					'Content-Type': 'multipart/form-data; boundary=x',
					'Content-Length': 11 * 1024 * 1024,
				},
			});
			upload.once('error', reject);
			upload.once('response', (response) => {
				resolve(response.statusCode);
				upload.destroy();
			});
			upload.flushHeaders();
		});

		expect(status).toBe(413);
	});

	test('serves an uploaded image and refuses a file that is not one', async () => {
		const upload = (name: string, mimeType: string, buffer: Buffer) =>
			pageRequest(page).post('/api/upload', {
				multipart: { file: { name, mimeType, buffer } },
				headers: formPostHeaders,
			});

		const { url } = (await (await upload('pixel.png', 'image/png', PIXEL_PNG)).json()) as { url: string };
		const image = await pageRequest(page).get(url);
		expect(image.status()).toBe(200);
		expect(image.headers()['content-type']).toBe('image/webp');

		expect((await upload('notes.png', 'image/png', Buffer.from('not an image'))).status()).toBe(400);
	});

	test('answers 404 for a post id that is not a number', async () => {
		expect((await pageRequest(page).get('/admin/posts/abc')).status()).toBe(404);
	});

	test('answers 400 for an invalid slug', async () => {
		const response = await pageRequest(page).post('/api/posts', {
			form: { title: 'Bad', slug: 'Not A Slug', content: 'x' },
			headers: formPostHeaders,
			maxRedirects: 0,
		});
		expect(response.status()).toBe(400);
	});

	test('deletes the post from the home page of a browser that has already opened it', async () => {
		await page.goto('/');
		await expect(page.getByRole('link', { name: `Edited in e2e ${slug}` })).toBeVisible();
		await page.goto('/admin');
		page.once('dialog', (dialog) => dialog.accept());
		await page
			.locator('tr', { hasText: slug })
			.getByRole('button', { name: /^Delete/ })
			.click();

		await expect(page).toHaveURL(/\/admin\/?$/);
		await expect(page.locator('tr', { hasText: slug })).toHaveCount(0);
		expect((await pageRequest(page).get(`/posts/${slug}`)).status()).toBe(404);
		await page.goto('/');
		await expect(page.getByRole('link', { name: `Edited in e2e ${slug}` })).toHaveCount(0);
	});

	test('signs out', async () => {
		await page.goto('/admin');
		await page.getByRole('button', { name: 'Sign out' }).click();

		await expect(page).toHaveURL('/');
		await page.goto('/admin');
		await expect(page).toHaveURL(/\/login\/?$/);
	});
});
