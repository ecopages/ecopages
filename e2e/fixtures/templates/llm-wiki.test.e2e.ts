import { readFile } from 'node:fs/promises';
import { expect, test } from '../../app-fixture.ts';

test('a source of the vault is served as it is, and an unknown name is not found', async ({ request }) => {
	const source = await request.get('/sources/source-demo.md');
	expect(source.status()).toBe(200);
	expect(await source.text()).toBe(await readFile('templates/llm-wiki/sources/source-demo.md', 'utf8'));

	expect((await request.get('/sources/no-such-source.md')).status()).toBe(404);
});
