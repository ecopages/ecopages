type SharedLayoutClientProbeState = {
	initializedAt: string;
	initCount: number;
	lastPathname: string;
	visitedPathnames: string[];
};

const PROBE_ATTRIBUTE = 'data-e2e-shared-layout-probe';

let moduleInitialized = false;

/**
 * Counts evaluations of the shared Layout's client module in a JSON attribute on `<html>`, which the e2e test
 * reads. The attribute survives re-evaluation of the module, so the count shows whether a navigation or an edit
 * loaded the module again.
 */
export function markSharedLayoutClientProbe() {
	if (moduleInitialized || typeof document === 'undefined') {
		return;
	}

	moduleInitialized = true;

	const pathname = window.location.pathname;
	const existing = document.documentElement.getAttribute(PROBE_ATTRIBUTE);
	const state: SharedLayoutClientProbeState = existing
		? (JSON.parse(existing) as SharedLayoutClientProbeState)
		: {
				initializedAt: new Date().toISOString(),
				initCount: 0,
				lastPathname: pathname,
				visitedPathnames: [],
			};

	state.initCount += 1;
	state.lastPathname = pathname;
	if (!state.visitedPathnames.includes(pathname)) {
		state.visitedPathnames.push(pathname);
	}

	document.documentElement.setAttribute(PROBE_ATTRIBUTE, JSON.stringify(state));
	console.log(`[e2e-react-layout-chunk:init] ${state.initializedAt} count=${state.initCount} path=${pathname}`);
}
