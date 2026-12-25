import { createRequire } from 'node:module';
import { describe, expect, it } from 'vitest';
import { readHydrationScript } from './hydration-script.ts';

const { version } = createRequire(import.meta.url)('solid-js/package.json') as { version: string };

describe('readHydrationScript', () => {
	it('reads the script of the installed Solid without its tag', () => {
		const content = readHydrationScript();

		expect(content).toContain('_$HY');
		expect(content).not.toContain('<script');
		expect(() => new Function(content)).not.toThrow();
	});

	it.each(['<script type="module">x</script>', '<script>other()</script>', ''])(
		'names the Solid version for output it cannot read: %s',
		(markup) => {
			expect(() => readHydrationScript(markup)).toThrow(`Solid ${version} wrote a hydration script`);
		},
	);
});
