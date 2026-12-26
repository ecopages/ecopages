import type { CacheStrategy } from '../types/cache-types.ts';
import type { StaticRoute } from '../types/contracts.ts';
import type { TemplateRoute } from '../router/server/route-registry.ts';
import type { AnyIntegrationPlugin } from '../plugins/integration-plugin.ts';
import { pageNeedsServer } from '../eco/page-data-hooks.ts';

/** One part of the app only a running server can answer, by what declares it: a file, or an app registration. */
export type ServerRequirement = {
	/** The source file, or the registration such as `GET /api/users`. */
	readonly source: string;
	readonly reason: string;
};

export type ServerRequirementsInput = {
	templateRoutes: readonly Pick<TemplateRoute, 'role' | 'filePath'>[];
	/** The handlers, groups and WebSockets the app registers, as `GET /api/users` or `WebSocket /ws`. */
	serverRoutes: readonly string[];
	staticRoutes: readonly StaticRoute[];
	/** The default export of a Page file. */
	loadPage: (filePath: string) => Promise<unknown>;
	defaultCacheStrategy: CacheStrategy | undefined;
};

const REQUEST_TIME_VIEW = 'renders at request time: it is dynamic, revalidating or uses middleware';

/**
 * Lists what the app's own routes and registrations need a server for. With {@link listIntegrationRequirements} it
 * decides whether `ecopages build` writes `<distDir>/server/`, and what `build.output: 'static'` refuses.
 *
 * @remarks
 * A server is needed for endpoints, app handlers and groups, WebSockets, and Pages and `app.static()` views that
 * render at request time, directly or through the app's default Cache Strategy (`pageNeedsServer`). Generated Files
 * never count: the build writes them, and any host serves them. An error page renders for a request the app already
 * answers, so it adds nothing. Every Page and view is loaded, even after one already needs a server, so a load
 * failure stops the build.
 */
export async function listServerRequirements(input: ServerRequirementsInput): Promise<ServerRequirement[]> {
	const requirements: ServerRequirement[] = input.serverRoutes.map((source) => ({
		source,
		reason: 'is registered on the app, and only a server answers it',
	}));
	for (const route of input.templateRoutes) {
		if (route.role === 'endpoint') {
			requirements.push({ source: route.filePath, reason: 'is an endpoint, which answers at request time' });
		} else if (route.role === 'page') {
			const page = await input.loadPage(route.filePath);
			if (pageNeedsServer(page, input.defaultCacheStrategy)) {
				requirements.push({ source: route.filePath, reason: `is a Page that ${REQUEST_TIME_VIEW}` });
			}
		}
	}
	for (const route of input.staticRoutes) {
		const view = (await route.loader()).default;
		if (pageNeedsServer(view, input.defaultCacheStrategy)) {
			requirements.push({
				source: route.loader.filePath ?? `app.static("${route.path}")`,
				reason: `is the view of app.static("${route.path}"), which ${REQUEST_TIME_VIEW}`,
			});
		}
	}
	return requirements;
}

/**
 * What each Integration says the app uses that only a server answers. A route of an Integration counts only through this.
 */
export function listIntegrationRequirements(
	declared: ReadonlyMap<AnyIntegrationPlugin['name'], readonly ServerRequirement[]>,
): ServerRequirement[] {
	return [...declared].flatMap(([name, requirements]) =>
		requirements.map(({ source, reason }) => ({ source, reason: `${reason} (Integration "${name}")` })),
	);
}

/**
 * Fails an app that declares `build.output: 'static'` when a part of it needs a server, naming each one.
 */
export function assertStaticOutput(output: 'auto' | 'static', requirements: readonly ServerRequirement[]): void {
	if (output !== 'static' || requirements.length === 0) return;
	throw new Error(
		`build.output is 'static', but these parts of the app need a server:\n${requirements.map(({ source, reason }) => `- ${source} ${reason}`).join('\n')}\nMake each one static, move a build-time response to a Generated File (.file.ts), or remove build.output.`,
	);
}
