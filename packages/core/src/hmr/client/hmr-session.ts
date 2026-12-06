let hmrConnected = false;
let hydrationDuration: number | undefined;

export function isHmrConnected(): boolean {
	return hmrConnected;
}

export function setHmrConnected(connected: boolean): void {
	hmrConnected = connected;
}

/** @internal */
export function reportHydrationDuration(ms: number): void {
	hydrationDuration = ms;
}

/** @internal */
export function readHydrationDuration(): number | undefined {
	return hydrationDuration;
}
