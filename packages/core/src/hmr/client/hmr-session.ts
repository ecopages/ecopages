let hmrConnected = false;
let hydrationDuration: number | undefined;

export function isHmrConnected(): boolean {
	return hmrConnected;
}

export function setHmrConnected(connected: boolean): void {
	hmrConnected = connected;
}

/** Records how many milliseconds an Integration took to hydrate the Page, which the Dev Toolbar shows. */
export function reportHydrationDuration(ms: number): void {
	hydrationDuration = ms;
}

/** Returns the last duration given to {@link reportHydrationDuration}, `undefined` before the first. */
export function readHydrationDuration(): number | undefined {
	return hydrationDuration;
}
