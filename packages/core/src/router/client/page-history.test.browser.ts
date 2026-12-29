import { afterEach, describe, expect, it } from 'vitest';
import { commitHistoryEntry, findUnheardTraversal } from './page-history.ts';

const startUrl = window.location.href;

afterEach(() => window.history.replaceState(null, '', startUrl));

type Entry = { key: string; index: number; url?: string | null; state?: unknown };

const toEntry = ({ state, url = null, ...entry }: Entry) =>
	({ ...entry, url, getState: () => state }) as unknown as NavigationHistoryEntry;

const createNavigation = (loaded: Entry, current: Entry) =>
	({ activation: { entry: toEntry(loaded) }, currentEntry: toEntry(current) }) as unknown as Navigation;

const routed = () => {
	commitHistoryEntry(new URL('?routed', startUrl), 'forward');
	return window.navigation.currentEntry!.getState();
};

describe('commitHistoryEntry', () => {
	it('adds an entry for a forward navigation', () => {
		const before = window.navigation.currentEntry!;
		commitHistoryEntry(new URL('?next', startUrl), 'forward');
		expect(window.location.search).toBe('?next');
		expect(window.navigation.currentEntry!.key).not.toBe(before.key);
	});

	it.each(['back', 'replace'] as const)('changes the URL of the entry for a %s navigation', (direction) => {
		const { key } = window.navigation.currentEntry!;
		commitHistoryEntry(new URL(`?${direction}`, startUrl), direction);
		expect(window.location.search).toBe(`?${direction}`);
		expect(window.navigation.currentEntry!.key).toBe(key);
	});

	it('keeps the state of the entry when the URL stays', () => {
		window.history.replaceState({ own: 1 }, '', startUrl);
		commitHistoryEntry(new URL(startUrl), 'replace');
		expect(window.history.state).toEqual({ own: 1 });
	});
});

describe('findUnheardTraversal', () => {
	const loaded = { key: 'loaded', index: 1, url: 'https://x.test/b' };

	it('finds nothing at the entry the document was loaded for', () => {
		expect(findUnheardTraversal(createNavigation(loaded, { ...loaded, state: routed() }))).toBeNull();
	});

	it('returns the loaded URL after going back', () => {
		expect(findUnheardTraversal(createNavigation(loaded, { key: 'a', index: 0 }))).toBe(loaded.url);
	});

	it('returns the loaded URL after going forward to a page of a router', () => {
		expect(findUnheardTraversal(createNavigation(loaded, { key: 'c', index: 2, state: routed() }))).toBe(
			loaded.url,
		);
	});

	it.each([undefined, null, 'text', { own: 1 }])(
		'leaves an entry a script of the app pushed, with state %j',
		(state) => {
			expect(findUnheardTraversal(createNavigation(loaded, { key: 'own', index: 2, state }))).toBeNull();
		},
	);

	it('finds nothing in a browser without the record of the loaded entry', () => {
		expect(findUnheardTraversal(undefined)).toBeNull();
		expect(findUnheardTraversal({ currentEntry: toEntry(loaded) } as unknown as Navigation)).toBeNull();
	});
});
