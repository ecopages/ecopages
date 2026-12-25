/**
 * The browser runtime of React Fast Refresh in `ecopages dev`, which every module compiled with React Refresh imports.
 *
 * @remarks
 * One instance serves the page through the development vendor graph's `@ecopages/react/refresh` entry.
 * It holds the React Refresh runtime that `@ecopages/react/refresh-setup` connected to React DOM.
 *
 * @module
 */

import RefreshRuntime from 'react-refresh/runtime';
import { registerHmrHandler, reloadIfModuleIsOutdated } from '@ecopages/core/dev-client';
import { hasFailedPageRoot } from '../../hydration/browser/page-root-failure.ts';
import { refetchServerRender } from '../../hydration/browser/server-document.ts';

/** The URL of the latest evaluation of each refreshable module, by module path. */
const latestModuleUrls = new Map<string, string>();

function toModulePath(moduleUrl: string): string {
	return new URL(moduleUrl, window.location.href).pathname;
}

export const createSignatureFunctionForTransform = RefreshRuntime.createSignatureFunctionForTransform;

/**
 * Registers the component `type` that the module at `moduleUrl` declares as `name`.
 *
 * @remarks
 * The family is the module path and the name, without the URL's query: each edit gives a module a new version or
 * cache-bust query, and every version must join the family of the first so React keeps the component's state.
 */
export function register(type: unknown, moduleUrl: string, name: string): void {
	RefreshRuntime.register(type, toFamilyId(moduleUrl, name));
}

/**
 * The `render` of each `eco.component` declaration whose component is not registered yet, by family id.
 *
 * @remarks
 * Compiled code records a declaration's `render` while it evaluates the options of the `eco.component` call, and
 * {@link registerComponent} takes it once the call returns, so an entry lives only within one declaration.
 */
const pendingRenders = new Map<string, unknown>();

function toFamilyId(moduleUrl: string, name: string): string {
	return `${toModulePath(moduleUrl)} ${name}`;
}

/**
 * Records `render`, the render function of the `eco.component` declaration `name` in the module at `moduleUrl`, for
 * {@link registerComponent}, and returns it.
 */
export function registerComponentRender<Render>(moduleUrl: string, name: string, render: Render): Render {
	pendingRenders.set(toFamilyId(moduleUrl, name), render);
	return render;
}

/**
 * Registers `component`, which `eco.component` returned for the declaration `name` in the module at `moduleUrl`, and
 * returns it.
 *
 * @remarks
 * `eco.component` returns a new function that calls the `render` of its options, so the hooks run in that function's
 * render while the refresh transform signs `render`. The component's signature takes `render`, which
 * {@link registerComponentRender} recorded, as its one custom hook, which gives it the hooks of `render`: an edit
 * that keeps them keeps the component's state, one that changes them remounts it.
 */
export function registerComponent<Component>(moduleUrl: string, name: string, component: Component): Component {
	const familyId = toFamilyId(moduleUrl, name);
	const render = pendingRenders.get(familyId);
	pendingRenders.delete(familyId);
	RefreshRuntime.register(component, familyId);
	RefreshRuntime.setSignature(component, '', false, () => [render]);
	return component;
}

/**
 * Makes the module at `moduleUrl` take its hot updates through React Refresh; each evaluation calls it once its
 * exports are initialized.
 *
 * @remarks
 * The first evaluation registers the module's handler, and later ones record their URL, so the handler can read the
 * exports of the version the page runs.
 */
export function acceptModule(moduleUrl: string): void {
	const modulePath = toModulePath(moduleUrl);
	const registered = latestModuleUrls.has(modulePath);
	latestModuleUrls.set(modulePath, moduleUrl);
	if (registered) reloadIfModuleIsOutdated(moduleUrl);
	else registerHmrHandler(moduleUrl, (url) => refreshModule(modulePath, url));
}

/**
 * Evaluates the new version of a module and refreshes its components in place, or declines when React cannot.
 *
 * @remarks
 * React's rule: a module is refreshed only when both its running and its new version export components and nothing
 * else, since a component's state survives an edit while a constant, hook or context another module imported would
 * keep its old value there. Importing the running version again returns its cached exports. A declined update goes
 * to the update's fallback, the Page update.
 *
 * Before it refreshes, the handler refetches the page's server render, merges its head and publishes the document
 * ({@link refetchServerRender}), since the edit can change the Page's Dependencies, such as a stylesheet the module
 * starts importing, and the props of a foreign child, whose Foreign Subtree reads its server HTML from that document.
 * The refreshed components therefore render with their stylesheets and subtrees in place. A head that cannot change
 * in place throws, so the HMR client reloads the page. A failed refetch keeps the head as it was and shows its error,
 * and the components still refresh; the next edit tries again.
 *
 * While the Page root waits for a render after an uncaught error ({@link hasFailedPageRoot}), the handler still
 * refreshes, so every other root takes the edit, and then declines, so the update's fallback, the Page update,
 * renders the new components into the Page root. That is how a Page recovers once a render error is fixed: React
 * Refresh retries a failed root only with the element it saw scheduled, and a root `hydrateRoot` created has none.
 * The state is read before the refresh, so an edit that makes the Page root fail applies, and its result is the
 * render error.
 */
async function refreshModule(modulePath: string, url: string): Promise<boolean> {
	const runningUrl = latestModuleUrls.get(modulePath) ?? url;
	const running = (await import(/* @vite-ignore */ runningUrl)) as Record<string, unknown>;
	const next = (await import(/* @vite-ignore */ url)) as Record<string, unknown>;
	if (!exportsOnlyComponents(running) || !exportsOnlyComponents(next)) {
		return false;
	}

	if ((await refetchServerRender()).status === 'reload') {
		throw new Error('[ecopages] The head of the page cannot change in place.');
	}
	const pageRootFailed = hasFailedPageRoot();
	RefreshRuntime.performReactRefresh();
	return !pageRootFailed;
}

/**
 * @remarks
 * A component registered with React Refresh counts whatever its name, such as one `eco.component` returns, which
 * {@link registerComponent} registers.
 */
function exportsOnlyComponents(moduleExports: Record<string, unknown>): boolean {
	const values = Object.values(moduleExports);
	return (
		values.length > 0 &&
		values.every(
			(value) =>
				RefreshRuntime.isLikelyComponentType(value) || RefreshRuntime.getFamilyByType(value) !== undefined,
		)
	);
}
