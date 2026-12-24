import { path } from '@ecopages/file-system/path';

/**
 * A Component a render showed as static HTML, outside an Island Host: its Integration, and its absolute file when
 * known.
 */
export type StaticComponentRender = {
	integrationName: string;
	componentFile: string | undefined;
};

/**
 * The Components each route rendered as static HTML, outside an Island Host, while HMR runs in this process.
 *
 * @remarks
 * Static HTML only changes when the page renders again, while an Island Host takes an edit in the browser. Planning
 * reads this to tell whether an edit an Integration applies in place on a page another Integration renders can skip
 * the reload (`DevelopmentInvalidationService.planFileChange`).
 *
 * A route is keyed by its file, as its `server-route-module` closure is, and keeps every static Component any of its
 * renders showed: one URL can render other Components for another visitor, and a tab may still show an earlier
 * render, so a later render never removes one. A route rendered in another thread, as a Lit Page is, becomes
 * `null` for good: its Components are unknown. The record is bounded by the routes and the Components they render.
 * A route with no record was not rendered by this process, so no open tab shows its current render; the Html
 * template, which every route renders, is no route and never has a record of its own.
 */
export class StaticComponentRenders {
	private readonly byRoute = new Map<string, Map<string, StaticComponentRender> | null>();

	record(routeFile: string, renders: readonly StaticComponentRender[] | null): void {
		const key = path.resolve(routeFile);
		const known = this.byRoute.get(key);
		if (known === null) return;
		if (renders === null) {
			this.byRoute.set(key, null);
			return;
		}
		const union = known ?? new Map<string, StaticComponentRender>();
		for (const render of renders) union.set(`${render.integrationName}:${render.componentFile ?? ''}`, render);
		this.byRoute.set(key, union);
	}

	/** Whether this process rendered the route at `routeFile`. */
	rendered(routeFile: string): boolean {
		return this.byRoute.has(path.resolve(routeFile));
	}

	/** The absolute file of every route this process rendered. */
	renderedFiles(): string[] {
		return [...this.byRoute.keys()];
	}

	/**
	 * Whether a render of the route at `routeFile` showed a Component of `integrationName` as static HTML that
	 * `reads` says may read the edited file, or rendered in another thread, where that is unknown.
	 */
	rendersStatically(
		routeFile: string,
		integrationName: string,
		reads: (componentFile: string | undefined) => boolean,
	): boolean {
		const renders = this.byRoute.get(path.resolve(routeFile));
		if (renders === undefined) return false;
		if (renders === null) return true;
		for (const render of renders.values()) {
			if (render.integrationName === integrationName && reads(render.componentFile)) return true;
		}
		return false;
	}
}
