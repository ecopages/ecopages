import { describe, expect, test, vi } from 'vitest';
import { tailwindV4Preset } from '../presets/tailwind-v4.ts';

const loaded = vi.hoisted(() => ({ count: 0 }));

vi.mock('@tailwindcss/oxide', async (importOriginal) => {
	loaded.count += 1;
	return importOriginal();
});

describe('Tailwind loading', () => {
	test('a change loads no Tailwind while no stylesheet uses it', async () => {
		const { preprocessor } = tailwindV4Preset({ referencePath: '/app/src/styles/tailwind.css' });
		const context = { rootDir: '/app' };

		await preprocessor!.transform('.a { color: red; }', '/app/src/a.css', context);
		await expect(preprocessor!.invalidate!(['/app/src/pages/index.tsx'])).resolves.toEqual([]);

		expect(loaded.count).toBe(0);
	});
});
