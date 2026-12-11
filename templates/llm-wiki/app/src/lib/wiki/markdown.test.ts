import { expect, test } from 'vitest';
import { wikiMarkdownAlternatePath } from './markdown';

test('wikiMarkdownAlternatePath keeps the category/page slug', () => {
	expect(wikiMarkdownAlternatePath('app/demo')).toBe('/wiki/app/demo.md');
});
