import { findVersionedUrl, recoverRefusedImport } from '@ecopages/core/dev-client';
import { hydrateSolidRoots } from './hydrate-solid-roots.ts';
import { reportLazyTriggersOnNavigation } from './lazy-trigger-notice.ts';

reportLazyTriggersOnNavigation();

/**
 * Hydrates the roots in development, each from the instance of its module that hot updates reach.
 *
 * @remarks
 * An edit can replace a module between the document and this import. The server then refuses the old version, and the
 * page reloads.
 */
export const hydrateRoot = hydrateSolidRoots(async (moduleUrl) => {
	const url = findVersionedUrl(moduleUrl);
	try {
		return await import(/* @vite-ignore */ url);
	} catch (error) {
		await recoverRefusedImport(url);
		throw error;
	}
});
