const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Stands in for a slow service. Replace the wait with a `fetch` of an address the browser may see. */
export async function loadForecast(): Promise<string> {
	await wait(1000);
	return 'Clear skies until the evening.';
}

/** Stands in for a slower service. */
export async function loadTides(): Promise<string> {
	await wait(3000);
	return 'High water at 14:20.';
}
