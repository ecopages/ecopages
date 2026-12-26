import type { EcoPagesUserConfig } from '../../../config/user-config-types.ts';
import type { CrossSitePolicy } from '../../../types/contracts.ts';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS', 'QUERY']);

function refuse(): Response {
	return Response.json({ error: 'Cross-origin request refused' }, { status: 403 });
}

/**
 * Checks a list of origins that may send cross-site requests.
 *
 * @param option - The name of the option that holds the list, for the error.
 * @throws When an entry is no exact HTTP(S) origin, since it would never match a request.
 */
export function assertTrustedOrigins(option: string, origins: unknown): void {
	if (origins === undefined) return;
	if (!Array.isArray(origins)) throw new Error(`${option} must be a list of HTTP(S) origins.`);
	for (const origin of origins) {
		const url = typeof origin === 'string' ? URL.parse(origin) : null;
		if (!url || (url.protocol !== 'https:' && url.protocol !== 'http:') || url.origin !== origin) {
			throw new Error(
				`Invalid ${option} entry ${JSON.stringify(origin)}. Use the exact HTTP(S) origin without a path.`,
			);
		}
	}
}

/**
 * @remarks
 * The transport has already applied its host policy to the request URL. A trusted Origin is an
 * explicit exception to Fetch Metadata. The ordinary Origin comparison is only a fallback.
 */
export function refuseCrossSiteRequest(
	request: Request,
	csrf: EcoPagesUserConfig['csrf'],
	crossSite?: CrossSitePolicy,
): Response | undefined {
	if (csrf === false || crossSite === false || SAFE_METHODS.has(request.method.toUpperCase())) return;

	const origin = request.headers.get('origin');
	if (origin && csrf?.trustedOrigins?.includes(origin)) return;

	const site = request.headers.get('sec-fetch-site');
	if (site !== null) return site === 'same-origin' || site === 'none' ? undefined : refuse();
	if (origin !== null) return origin === new URL(request.url).origin ? undefined : refuse();
	return crossSite === 'allow-non-browser' ? undefined : refuse();
}
