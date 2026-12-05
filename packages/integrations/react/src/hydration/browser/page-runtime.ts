import type { PageHmr, PageRoot } from './page-hydration.ts';

type PageState = {
	readonly module: string;
	readonly props: Record<string, unknown>;
	readonly tiers?: readonly Record<string, unknown>[];
	readonly document?: Document;
};

let page: PageState | undefined;
let pageRoot: PageRoot | null = null;
let mountGeneration = 0;
let cleanup: (() => void) | undefined;
let pageHmr: PageHmr | undefined;
let unregisterPageHmr: (() => void) | undefined;

export function getPageState(): PageState | undefined {
	return page;
}

export function setPageState(state: PageState): void {
	page = state;
}

export function clearPageState(): void {
	page = undefined;
}

export function getPageRoot(): PageRoot | null {
	return pageRoot;
}

export function setPageRoot(root: PageRoot | null): void {
	pageRoot = root;
}

export function getMountGeneration(): number {
	return mountGeneration;
}

export function bumpMountGeneration(): void {
	mountGeneration += 1;
}

export function setCleanupPageRoot(callback: () => void): void {
	cleanup = callback;
}

/** @remarks Releases the callback before invoking it so repeated or reentrant cleanup is safe. */
export function cleanupPageRoot(): void {
	const callback = cleanup;
	cleanup = undefined;
	callback?.();
}

export function getPageHmr(): PageHmr | undefined {
	return pageHmr;
}

export function setPageHmr(hmr?: PageHmr): void {
	pageHmr = hmr;
}

export function setPageHmrUnregister(unregister?: () => void): void {
	unregisterPageHmr?.();
	unregisterPageHmr = unregister;
}
