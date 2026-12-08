import { path } from '@ecopages/file-system/path';
import { fileSystem } from '@ecopages/file-system';
import type { EcoPagesAppConfig } from '../config/internal-types.ts';
import type { RouteKind, RouteRole, TemplateRoute } from '../router/server/route-registry.ts';
import { requireAppRuntime } from '../utils/app-runtime.ts';
import { toRootRelativePath } from '../utils/root-relative-path.ts';
import { ensureProductionBuildId } from './production-build-id.ts';
import { SERVER_BUNDLE_DIR } from '../utils/resolve-entry-file.ts';
import { getServerBundleOutputPaths } from './server-bundle-deploy-manifest.ts';

export const PRODUCTION_ROUTES_FILENAME = 'routes.json';

type SerializedTemplateRoute = {
	pathname: string;
	kind: RouteKind;
	role: RouteRole;
	filePath: string;
	/** The source key of {@link filePath}, which a start keys the route's module by without reading the source folder. */
	sourceKey: string;
	paramNames: string[];
};

export type ProductionRouteList = {
	buildId: string;
	routes: SerializedTemplateRoute[];
};

export function getProductionRouteListPath(appConfig: EcoPagesAppConfig): string {
	return path.join(getServerBundleOutputPaths(appConfig).serverOutdir, PRODUCTION_ROUTES_FILENAME);
}

function getProductionRouteListPathFromDist(rootDir: string, distDir: string): string {
	return path.join(path.resolve(rootDir, distDir), SERVER_BUNDLE_DIR, PRODUCTION_ROUTES_FILENAME);
}

/**
 * Writes the filesystem route list `ecopages start` loads instead of scanning sources.
 */
export function writeProductionRouteList(appConfig: EcoPagesAppConfig, routes: readonly TemplateRoute[]): void {
	const { sourceKeys } = requireAppRuntime(appConfig);
	const payload: ProductionRouteList = {
		buildId: ensureProductionBuildId(appConfig),
		routes: routes.map((route) => ({
			pathname: route.pathname,
			kind: route.kind,
			role: route.role,
			filePath: toRootRelativePath(appConfig.rootDir, route.filePath),
			sourceKey: sourceKeys.key(route.filePath),
			paramNames: [...(route.paramNames ?? [])],
		})),
	};
	const listPath = getProductionRouteListPath(appConfig);
	fileSystem.ensureDir(path.dirname(listPath));
	fileSystem.write(listPath, `${JSON.stringify(payload, null, '\t')}\n`);
}

const ROUTE_KINDS: readonly unknown[] = ['exact', 'catch-all', 'dynamic'] satisfies RouteKind[];
const ROUTE_ROLES: readonly unknown[] = ['page', 'endpoint', 'file'] satisfies RouteRole[];

function isSerializedTemplateRoute(value: unknown): value is SerializedTemplateRoute {
	if (typeof value !== 'object' || value === null) return false;
	const route = value as Record<string, unknown>;
	return (
		typeof route.pathname === 'string' &&
		ROUTE_KINDS.includes(route.kind) &&
		ROUTE_ROLES.includes(route.role) &&
		typeof route.filePath === 'string' &&
		typeof route.sourceKey === 'string' &&
		Array.isArray(route.paramNames) &&
		route.paramNames.every((name) => typeof name === 'string')
	);
}

/** Whether `value` is a route list `ecopages build` writes: a build id and well-formed routes. */
export function isProductionRouteList(value: unknown): value is ProductionRouteList {
	if (typeof value !== 'object' || value === null) return false;
	const list = value as Record<string, unknown>;
	return (
		typeof list.buildId === 'string' && Array.isArray(list.routes) && list.routes.every(isSerializedTemplateRoute)
	);
}

function parseProductionRouteList(raw: string): ProductionRouteList | undefined {
	try {
		const parsed: unknown = JSON.parse(raw);
		return isProductionRouteList(parsed) ? parsed : undefined;
	} catch {
		return undefined;
	}
}

/** The source key of each route of `list`, by its path relative to the root. */
export function recordedRouteSourceKeys(list: ProductionRouteList): Record<string, string> {
	return Object.fromEntries(list.routes.map((route) => [route.filePath, route.sourceKey]));
}

export function readProductionRouteList(appConfig: EcoPagesAppConfig): ProductionRouteList | undefined {
	const listPath = getProductionRouteListPath(appConfig);
	if (!fileSystem.exists(listPath)) {
		return undefined;
	}
	return parseProductionRouteList(fileSystem.readFileSync(listPath));
}

export function readProductionRouteListFromDist(rootDir: string, distDir: string): ProductionRouteList | undefined {
	const listPath = getProductionRouteListPathFromDist(rootDir, distDir);
	if (!fileSystem.exists(listPath)) {
		return undefined;
	}
	return parseProductionRouteList(fileSystem.readFileSync(listPath));
}

/**
 * Restores template routes from `dist/server/routes.json`, resolving file paths against `rootDir`.
 *
 * @param options.required - Set at a sealed start, which serves only what the build recorded: a missing or invalid
 * list then fails with the rebuild notice instead of returning `undefined`, so the caller never scans for routes.
 */
export function loadProductionTemplateRoutes(
	appConfig: EcoPagesAppConfig,
	options: { required?: boolean } = {},
): TemplateRoute[] | undefined {
	const list = readProductionRouteList(appConfig);
	if (!list) {
		if (!options.required) return undefined;
		throw new Error(
			`The production route list ${toRootRelativePath(appConfig.rootDir, getProductionRouteListPath(appConfig))} is invalid or unreadable. Run \`ecopages build\` again.`,
		);
	}
	return list.routes.map((route) => ({
		pathname: route.pathname,
		kind: route.kind,
		role: route.role,
		filePath: path.resolve(appConfig.rootDir, route.filePath),
		paramNames: route.paramNames,
	}));
}
