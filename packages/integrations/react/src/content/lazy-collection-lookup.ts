import { createElement, lazy, useSyncExternalStore, type ComponentType, type LazyExoticComponent } from 'react';
import type { EcoComponent } from '@ecopages/core';

type CollectionComponent = EcoComponent<Record<string, unknown>>;

/** Structural copy of the content-processor `ContentCollectionLoader`, which this package does not depend on. */
export type CollectionLoader = {
	(slug: string): Promise<CollectionComponent>;
	readonly collection: string;
};

export type LazyCollectionComponents = {
	get(slug: string): LazyExoticComponent<ComponentType<Record<string, unknown>>>;
};

export type CollectionLookup = LazyCollectionComponents & {
	loader: CollectionLoader;
	refresh(): void;
};

type LoadedEntry = {
	Host: ComponentType<Record<string, unknown>>;
	set(component: CollectionComponent): void;
};

/**
 * @remarks
 * The lazy type resolves to `Host` once, so React keeps it mounted. A newer component for the
 * entry re-renders `Host` instead of suspending again, so the Suspense fallback is not shown.
 */
function createLoadedEntry(initial: CollectionComponent): LoadedEntry {
	let current = initial;
	const listeners = new Set<() => void>();
	const subscribe = (listener: () => void) => {
		listeners.add(listener);
		return () => listeners.delete(listener);
	};
	const getSnapshot = () => current;

	function LoadedCollectionEntry(props: Record<string, unknown>) {
		return createElement(useSyncExternalStore(subscribe, getSnapshot, getSnapshot), props);
	}

	return {
		Host: LoadedCollectionEntry,
		set(component) {
			if (component === current) return;
			current = component;
			for (const listener of listeners) listener();
		},
	};
}

/**
 * Creates the lookup of one collection.
 *
 * @param keepFailed - Called when a load fails; the entry keeps its error until `dropFailed` runs. Without it a
 * failed entry is dropped at once, so the next render loads it again.
 */
export function createLookup(
	loader: CollectionLoader,
	keepFailed?: (dropFailed: () => void) => void,
): CollectionLookup {
	const components = new Map<string, ReturnType<LazyCollectionComponents['get']>>();
	const loaded = new Map<string, LoadedEntry>();
	const failed = new Set<string>();

	const dropFailed = () => {
		for (const slug of failed) components.delete(slug);
		failed.clear();
	};

	const lookup: CollectionLookup = {
		loader,
		get(slug) {
			let component = components.get(slug);
			if (!component) {
				component = lazy(async () => {
					try {
						const entry = createLoadedEntry(await lookup.loader(slug));
						loaded.set(slug, entry);
						return { default: entry.Host };
					} catch (error) {
						failed.add(slug);
						if (keepFailed) keepFailed(dropFailed);
						else dropFailed();
						throw error;
					}
				});
				components.set(slug, component);
			}
			return component;
		},
		refresh() {
			dropFailed();
			const current = lookup.loader;
			for (const [slug, entry] of loaded) {
				current(slug).then(
					(component) => {
						if (lookup.loader === current) entry.set(component);
					},
					(error: unknown) => {
						console.error(
							`[ecopages] Reloading collection entry "${slug}" failed; keeping the loaded entry:`,
							error,
						);
					},
				);
			}
		},
	};
	return lookup;
}
