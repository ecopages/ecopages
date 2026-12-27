const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Stands in for a slow service.
 *
 * @remarks
 * This module is in the browser bundle, so put no secret or database query in it. Replace the wait with a `fetch` of
 * an API handler that both the server and the browser can call.
 */
export async function loadForecast(): Promise<string> {
	await wait(1000);
	return 'Clear skies until the evening.';
}

/** Stands in for a slower service. */
export async function loadTides(): Promise<string> {
	await wait(3000);
	return 'High water at 14:20.';
}
