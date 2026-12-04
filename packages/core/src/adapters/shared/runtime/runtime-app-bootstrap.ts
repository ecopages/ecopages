import { DEFAULT_ECOPAGES_HOSTNAME, DEFAULT_ECOPAGES_PORT } from '../../../constants.ts';
import { getEcopagesEnv } from '../../../env.ts';
import type { ReturnParseCliArgs } from '../../../utils/parse-cli-args.ts';

export type RuntimeBinding = {
	runtimeOrigin: string;
	serveOptions: Record<string, unknown>;
	watch: boolean;
	/** Whether preview may bind to the next free port when the preferred port is busy. */
	allowPortFallback: boolean;
};

function normalizeOriginHostname(hostname: string): string {
	if (hostname.includes(':') && !hostname.startsWith('[') && !hostname.endsWith(']')) {
		return `[${hostname}]`;
	}

	return hostname;
}

export function resolveServeRuntimeOrigin(serveOptions: { hostname?: string; port?: number | string }): string {
	const hostname = normalizeOriginHostname(String(serveOptions.hostname ?? DEFAULT_ECOPAGES_HOSTNAME));
	const port = Number(serveOptions.port ?? DEFAULT_ECOPAGES_PORT);

	return `http://${hostname}:${port}`;
}

/**
 * The address a server binds when only the environment names it: `ECOPAGES_PORT` and `ECOPAGES_HOSTNAME`, or the
 * defaults.
 *
 * @remarks
 * The CLI sets both from `--port` and `--hostname`, so its supervisor reads this to serve a failed dev start where the
 * dev server listens. A port or hostname the app passes to `app.start()` comes on top in the app
 * ({@link resolveRuntimeBinding}), and the supervisor cannot see it.
 */
export function resolveEnvServeAddress(env: NodeJS.ProcessEnv): { hostname: string; port: number } {
	const envPort = getEcopagesEnv('ECOPAGES_PORT', env);
	return {
		hostname: getEcopagesEnv('ECOPAGES_HOSTNAME', env) ?? DEFAULT_ECOPAGES_HOSTNAME,
		port: envPort ? Number(envPort) : DEFAULT_ECOPAGES_PORT,
	};
}

export function resolveRuntimeBinding(options: {
	cliArgs: ReturnParseCliArgs;
	serverOptions?: Record<string, unknown>;
	env?: NodeJS.ProcessEnv;
}): RuntimeBinding {
	const env = options.env ?? process.env;
	const envAddress = resolveEnvServeAddress(env);
	const portExplicitlyConfigured =
		options.cliArgs.port !== undefined ||
		Boolean(getEcopagesEnv('ECOPAGES_PORT', env)) ||
		options.serverOptions?.port !== undefined;
	const preferredPort = options.cliArgs.port ?? envAddress.port;
	const preferredHostname = options.cliArgs.hostname ?? envAddress.hostname;

	return {
		allowPortFallback: !portExplicitlyConfigured,
		runtimeOrigin: resolveServeRuntimeOrigin({
			hostname: preferredHostname,
			port: preferredPort,
		}),
		serveOptions: {
			port: preferredPort,
			hostname: preferredHostname,
			...(options.serverOptions ?? {}),
		},
		watch: options.cliArgs.dev,
	};
}
