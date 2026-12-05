let hmrConnected = false;
let activePageModule: string | undefined;
let hydrationDuration: number | undefined;

export function isHmrConnected(): boolean {
	return hmrConnected;
}

export function setHmrConnected(connected: boolean): void {
	hmrConnected = connected;
}

export function setActivePageModule(url: string | undefined): void {
	activePageModule = url;
}

export function getActivePageModule(): string | undefined {
	return activePageModule;
}

/** @internal */
export function reportHydrationDuration(ms: number): void {
	hydrationDuration = ms;
}

/** @internal */
export function readHydrationDuration(): number | undefined {
	return hydrationDuration;
}
