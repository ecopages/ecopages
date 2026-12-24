import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { generatedModulePath, renderMigrationsModule } from './embed-migrations.ts';

test('migrations.generated.ts holds the migrations of the migrations folder; run `pnpm db:generate` when it does not', async () => {
	const generated = await readFile(generatedModulePath, 'utf8');

	expect(generated.replaceAll('\r\n', '\n')).toBe(renderMigrationsModule());
});

test('a checkout with CRLF line endings generates the same module', async () => {
	const folder = await mkdtemp(path.join(tmpdir(), 'eco-commerce-migrations-'));
	try {
		await cp(path.join(import.meta.dirname, 'migrations'), folder, { recursive: true });
		for (const name of (await readdir(folder)).filter((entry) => entry.endsWith('.sql'))) {
			const file = path.join(folder, name);
			await writeFile(file, (await readFile(file, 'utf8')).replace(/\r?\n/gu, '\r\n'));
		}

		expect(renderMigrationsModule(folder)).toBe(renderMigrationsModule());
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
});
