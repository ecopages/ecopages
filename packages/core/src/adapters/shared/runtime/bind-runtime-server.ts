import type { Server as NodeHttpServer } from 'node:http';
import type { NodeRuntimeServeOptions, RuntimeHost } from '../../node/runtime-host.ts';
import { DEFAULT_ECOPAGES_HOSTNAME } from '../../../constants.ts';
import { isPortAvailable, isPortInUseError, PortManager, type PromptFunction } from './port-manager.ts';
import { appLogger } from '../../../global/app-logger.ts';

/**
 * Starts a runtime server, optionally negotiating a fallback port via
 * {@link PortManager}.
 *
 * @remarks
 * `prompt` asks whether to move to the next free port when the requested one is taken; the dev and build hosts pass
 * it (`AppHost.promptForPort`). Without the port manager, a taken port fails with a message naming it.
 */
export async function bindRuntimeServer(
	runtimeHost: RuntimeHost,
	options: {
		serveOptions: NodeRuntimeServeOptions;
		allowPortFallback: boolean;
		usePortManager: boolean;
		prompt?: PromptFunction;
	},
): Promise<{ server: NodeHttpServer; port: number; runtimeOrigin: string }> {
	const preferredPort = Number(options.serveOptions.port);
	if (!options.usePortManager) {
		const server = await startOnRequestedPort(runtimeHost, options.serveOptions);
		const runtimeOrigin = runtimeHost.getOrigin(server, options.serveOptions);
		return {
			server,
			port: Number(new URL(runtimeOrigin).port || preferredPort),
			runtimeOrigin,
		};
	}

	let activeServer: NodeHttpServer | undefined;
	let activeRuntimeOrigin: string | undefined;

	const portManager = new PortManager({
		startOnPort: async (port) => {
			const serveOptions = { ...options.serveOptions, port };
			const server = await runtimeHost.start(serveOptions);
			const runtimeOrigin = runtimeHost.getOrigin(server, serveOptions);
			const boundPort = Number(new URL(runtimeOrigin).port || port);
			activeServer = server;
			activeRuntimeOrigin = runtimeOrigin;
			return boundPort;
		},
		prompt: options.prompt,
		probePort: (port) => isPortAvailable(port, options.serveOptions.hostname ?? DEFAULT_ECOPAGES_HOSTNAME),
		warn: (message) => appLogger.warn(message),
	});

	const boundPort = await portManager.bind({
		preferredPort,
		allowPortFallback: options.allowPortFallback,
	});

	if (!boundPort || !activeServer || !activeRuntimeOrigin) {
		throw new Error(`Failed to bind development server on port ${preferredPort}.`);
	}

	return {
		server: activeServer,
		port: boundPort,
		runtimeOrigin: activeRuntimeOrigin,
	};
}

async function startOnRequestedPort(
	runtimeHost: RuntimeHost,
	serveOptions: NodeRuntimeServeOptions,
): Promise<NodeHttpServer> {
	try {
		return await runtimeHost.start(serveOptions);
	} catch (error) {
		if (!isPortInUseError(error)) throw error;
		const hostname = serveOptions.hostname ?? DEFAULT_ECOPAGES_HOSTNAME;
		throw new Error(
			`Port ${serveOptions.port} on ${hostname} is already in use. Stop the process that holds it, or choose another port with --port or ECOPAGES_PORT.`,
			{ cause: error },
		);
	}
}
