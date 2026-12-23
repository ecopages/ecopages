export const guardsPath = '/patterns/guards/';

/** The requests the guards demo answers, each chosen by `?case=`. A request without a case is let through. */
export const guardCases = [
	{ name: 'invalid', label: 'Invalid request', result: '400 and its error Page' },
	{ name: 'signed-out', label: 'Signed out', result: '401 and its error Page' },
	{ name: 'forbidden', label: 'Wrong role', result: '403 and its error Page' },
	{ name: 'conflict', label: 'Conflict', result: '409 and its error Page' },
	{ name: 'broken', label: 'Middleware that throws', result: '500 and its error Page' },
	{ name: 'redirect', label: 'Redirect', result: 'a redirect back to the guards Page' },
] as const;

export type GuardCaseName = (typeof guardCases)[number]['name'];

export const getGuardCaseHref = (name: GuardCaseName): string => `${guardsPath}?case=${name}`;

/** Where the `redirect` case sends the visitor. */
export const guardRedirectHref = `${guardsPath}?redirected`;
