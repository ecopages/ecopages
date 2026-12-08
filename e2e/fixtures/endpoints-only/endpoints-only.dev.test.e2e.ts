import { expect, test } from '../../app-fixture.ts';

test.describe('A Generated File that lists paths, under ecopages dev', () => {
	test('answers a path it lists, and 404 for one it does not list, as the production server does', async ({
		request,
	}) => {
		const listed = await request.get('/notes/listed.txt');
		expect(listed.status()).toBe(200);
		expect(await listed.text()).toBe('note listed');

		expect((await request.get('/notes/%6cisted.txt')).status()).toBe(200);
		expect((await request.get('/notes/unlisted.txt')).status()).toBe(404);
		const head = await request.head('/notes/listed.txt');
		expect(head.status()).toBe(200);
		expect(await head.text()).toBe('');
		expect((await request.get('/notes/listed%2Fextra.txt')).status()).toBe(404);
	});
});
