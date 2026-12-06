import type { EcoRouter } from './eco-router.ts';

let activeRouter: EcoRouter | undefined;

export function getActiveRouter(): EcoRouter | undefined {
	return activeRouter;
}

export function setActiveRouter(router: EcoRouter): void {
	activeRouter = router;
}

export function clearActiveRouter(router: EcoRouter): void {
	if (activeRouter === router) {
		activeRouter = undefined;
	}
}
