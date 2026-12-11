import { describe, expect, it } from 'vitest';
import { highlightCodeTab } from './highlight-code-tab.ts';

describe('highlightCodeTab', () => {
	it('emits dual-theme markup, keeps every line and copies the exact source', () => {
		const code = 'export default {\n\tprocessors: [],\n};';
		const tab = highlightCodeTab({ id: 'a', label: 'A', code });

		expect(tab.content).toBe(code);
		expect(tab.html).toContain('--shiki-light:');
		expect(tab.html).toContain('--shiki-dark:');
		expect(tab.html.match(/class="line"/g)).toHaveLength(3);
		expect(tab.html).toContain('data-rehype-pretty-code-figure');
	});
});
