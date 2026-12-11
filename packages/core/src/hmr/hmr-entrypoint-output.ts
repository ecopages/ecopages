import { path } from '@ecopages/file-system/path';
import type { ResolvedHmrEntrypoint } from '../types/contracts.ts';

function resolveRegisteredEntrypoint(
	registered: ReadonlyMap<string, ResolvedHmrEntrypoint>,
	filePath: string,
): ResolvedHmrEntrypoint | undefined {
	return registered.get(path.resolve(filePath));
}

export function isRegisteredDevTransformEntrypoint(
	registered: ReadonlyMap<string, ResolvedHmrEntrypoint>,
	filePath: string,
): boolean {
	return resolveRegisteredEntrypoint(registered, filePath) !== undefined;
}

export function isRegisteredScriptEntrypoint(
	registered: ReadonlyMap<string, ResolvedHmrEntrypoint>,
	filePath: string,
): boolean {
	return resolveRegisteredEntrypoint(registered, filePath)?.role === 'script';
}
