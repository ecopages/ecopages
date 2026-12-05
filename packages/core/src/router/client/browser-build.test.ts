import { describe, expect, it } from 'vitest';
import { isSameBrowserBuild, readBrowserBuild } from './browser-build.ts';

function documentWithBrowserBuild(content: string | null): Document {
	return {
		querySelector(selector: string) {
			return selector === 'meta[name="eco-browser-build"]' && content !== null
				? { getAttribute: (name: string) => (name === 'content' ? content : null) }
				: null;
		},
	} as unknown as Document;
}

describe('browser build identity', () => {
	it('reads the identity from a document', () => {
		expect(readBrowserBuild(documentWithBrowserBuild('app-a'))).toBe('app-a');
		expect(readBrowserBuild(documentWithBrowserBuild(null))).toBeNull();
	});

	it.each([
		{ current: 'app-a', next: 'app-b', matches: false },
		{ current: 'app-a', next: 'app-a', matches: true },
		{ current: 'app-a', next: null, matches: false },
		{ current: null, next: 'app-a', matches: false },
		{ current: null, next: null, matches: true },
	])('matches $next with $current only when their identities agree', ({ current, next, matches }) => {
		expect(isSameBrowserBuild(documentWithBrowserBuild(next), documentWithBrowserBuild(current))).toBe(matches);
	});
});
