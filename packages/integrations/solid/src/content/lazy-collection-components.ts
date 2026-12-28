import type { EcoComponent } from '@ecopages/core';
import type { JSX } from '@solidjs/web';
import { lazy, type Component } from 'solid-js';
import { COLLECTION_ENTRY_PREFIX } from '../solid.constants.ts';

type CollectionComponent = EcoComponent<Record<string, unknown>, JSX.Element>;

/** Structural copy of the content-processor `ContentCollectionLoader`, which this package does not depend on. */
export type CollectionLoader = {
	(slug: string): Promise<CollectionComponent>;
	readonly collection: string;
};

export type LazyCollectionComponents = {
	get(slug: string): Component<Record<string, unknown>>;
};

/**
 * Creates a per-slug `lazy` lookup for an `ecopages:content/<collection>/component` loader.
 *
 * @remarks
 * Call once at module level so every render of a slug reuses the same lazy component. On the server each loaded entry
 * reports its source key through `$$moduleUrl` so Solid's asset manifest preloads its browser module before hydration.
 * `lazy` receives an explicit third argument of `undefined` so `createLazyModuleIdPlugin` leaves it alone.
 */
export function createLazyCollectionComponents(loadComponent: CollectionLoader): LazyCollectionComponents {
	const components = new Map<string, Component<Record<string, unknown>>>();
	return {
		get(slug) {
			let component = components.get(slug);
			if (!component) {
				component = lazy(
					async () => {
						const entry = await loadComponent(slug);
						const file = entry.config?.identity?.file;
						return {
							default: entry as Component<Record<string, unknown>>,
							...(file && { $$moduleUrl: `${COLLECTION_ENTRY_PREFIX}${file}` }),
						};
					},
					undefined,
					undefined,
				);
				components.set(slug, component);
			}
			return component;
		},
	};
}
