import { createSignal, type Signal } from 'solid-js';

/** Options of `useRouter().navigate`. */
export type RouterNavigateRequestOptions = {
	/** Replaces the current history entry instead of pushing a new one. */
	replace?: boolean;
};

export type RouterState = {
	/**
	 * Navigates to a URL and pushes a history entry, like following a link.
	 *
	 * @remarks
	 * Pass `{ replace: true }` to replace the current entry instead.
	 */
	navigate: (url: string, options?: RouterNavigateRequestOptions) => Promise<void>;
	/** Whether a navigation is running. */
	isNavigating: () => boolean;
};

let navigating: Signal<boolean> | undefined;
let activeNavigate: RouterState['navigate'] | undefined;

function getNavigatingSignal(): Signal<boolean> {
	return (navigating ??= createSignal(false, { ownedWrite: true }));
}

export function setNavigating(value: boolean): void {
	getNavigatingSignal()[1](value);
}

/** Makes `navigate` the one `useRouter()` returns. */
export function setActiveNavigate(navigate: RouterState['navigate'] | undefined): void {
	activeNavigate = navigate;
}

export function getRouterState(): RouterState | undefined {
	return activeNavigate && { navigate: activeNavigate, isNavigating: getNavigatingSignal()[0] };
}
