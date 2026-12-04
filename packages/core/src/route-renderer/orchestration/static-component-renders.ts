import { path } from '@ecopages/file-system/path';

/** A Component a render showed as static HTML, outside an Island Host: its Integration, and its file when known. */
export type StaticComponentRender = {
	integrationName: string;
	componentFile: string | undefined;
};

/**
 * The Components each route rendered as static HTML, outside an Island Host, in this process, in development.
 *
 * @remarks
 * Static HTML only changes when the page renders again, while an Island Host takes an edit in the browser. Planning
 * reads this to tell whether an edit an Integration applies in place on a page another Integration renders can skip
 * the reload (`DevelopmentInvalidationService.planFileChange`).
 *
 * A route is keyed by its file, as its `server-route-module` closure is, and each render of it by its params and
 * query, so the latest render of each instance counts. A route this process never rendered has no record, and no
 * open page shows it. A route rendered in another thread, as a Lit Page is, records `null`: its Components are
 * unknown.
 */
export class StaticComponentRenders {
	private readonly byRoute = new Map<string, Map<string, readonly StaticComponentRender[] | null>>();

	record(routeFile: string, instanceKey: string, renders: readonly StaticComponentRender[] | null): void {
		const key = path.resolve(routeFile);
		let instances = this.byRoute.get(key);
		if (!instances) {
			instances = new Map();
			this.byRoute.set(key, instances);
		}
		instances.set(instanceKey, renders);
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
		const instances = this.byRoute.get(path.resolve(routeFile));
		if (!instances) return false;
		for (const renders of instances.values()) {
			if (renders === null) return true;
			if (renders.some((render) => render.integrationName === integrationName && reads(render.componentFile))) {
				return true;
			}
		}
		return false;
	}
}
