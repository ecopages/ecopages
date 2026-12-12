import { describe, expect, it } from 'vitest';
import './index.ts';
import '@ecopages/docs-kit/search/docs-search';
import { DOCS_PAGE_TAGS } from './rendered-tags.test-support.ts';

describe('@ecopages/docs-kit/elements with @ecopages/docs-kit/search/docs-search', () => {
	it('defines every custom element a docs page renders', () => {
		expect(DOCS_PAGE_TAGS.filter((tag) => !customElements.get(tag))).toEqual([]);
	});
});
