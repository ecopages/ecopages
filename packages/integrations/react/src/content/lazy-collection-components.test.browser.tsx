import type { EcoComponent } from '@ecopages/core';
import { Component, startTransition, Suspense, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createLazyCollectionComponents } from './lazy-collection-components.ts';

type Entry = EcoComponent<Record<string, unknown>>;

class Boundary extends Component<{ children: ReactNode }, { message?: string }> {
	override state: { message?: string } = {};

	static getDerivedStateFromError(error: Error) {
		return { message: error.message };
	}

	override render() {
		return this.state.message ? <p>caught: {this.state.message}</p> : this.props.children;
	}
}

let collectionCount = 0;

describe('createLazyCollectionComponents in the browser', () => {
	let container: HTMLDivElement;
	let root: Root;
	let secondFails: boolean;
	let show: (slug: string) => void;
	let evaluatePageAgain: () => void;
	const load = vi.fn(async (slug: string): Promise<Entry> => {
		await new Promise((resolve) => setTimeout(resolve));
		if (slug === 'second' && secondFails) throw new Error('chunk failed');
		return (() => <p>{slug} post</p>) as unknown as Entry;
	});

	beforeEach(async () => {
		secondFails = true;
		load.mockClear();
		vi.spyOn(console, 'error').mockImplementation(() => {});
		collectionCount += 1;
		const collection = `browser-posts-${collectionCount}`;
		const createPosts = () =>
			createLazyCollectionComponents(Object.assign((slug: string) => load(slug), { collection }));
		const posts = createPosts();
		evaluatePageAgain = createPosts;
		function Page({ slug }: { slug: string }) {
			const Content = posts.get(slug);
			return (
				<Suspense fallback="loading">
					<Content />
				</Suspense>
			);
		}
		function App() {
			const [slug, setSlug] = useState('first');
			show = (next) => startTransition(() => setSlug(next));
			return (
				<Boundary key={slug}>
					<Page slug={slug} />
				</Boundary>
			);
		}
		container = document.body.appendChild(document.createElement('div'));
		root = createRoot(container);
		root.render(<App />);
		await expect.poll(() => container.textContent).toBe('first post');
	});

	afterEach(() => {
		root.unmount();
		container.remove();
		vi.restoreAllMocks();
	});

	const secondLoads = () => load.mock.calls.filter(([slug]) => slug === 'second').length;

	it('gives a load that keeps failing to the error boundary after one request', async () => {
		show('second');

		await expect.poll(() => container.textContent).toBe('caught: chunk failed');
		expect(secondLoads()).toBe(1);
	});

	it('loads a failed entry again after a client navigation', async () => {
		show('second');
		await expect.poll(() => container.textContent).toBe('caught: chunk failed');
		secondFails = false;

		document.dispatchEvent(new CustomEvent('eco:before-swap'));
		show('first');
		await expect.poll(() => container.textContent).toBe('first post');
		show('second');

		await expect.poll(() => container.textContent).toBe('second post');
		expect(secondLoads()).toBe(2);
	});
	it('loads a failed entry again when HMR evaluates the Page with a new loader', async () => {
		show('second');
		await expect.poll(() => container.textContent).toBe('caught: chunk failed');
		secondFails = false;

		evaluatePageAgain();
		show('first');
		await expect.poll(() => container.textContent).toBe('first post');
		show('second');

		await expect.poll(() => container.textContent).toBe('second post');
		expect(secondLoads()).toBe(2);
	});
});
