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

export function encodeHmrDynamicSegments(filepath: string): string {
	return filepath.replace(/\[([^\]]+)\]/g, '_$1_');
}

export function decodeHmrDynamicSegments(filepath: string): string {
	return filepath.replace(/_([^_/\\]+)_/g, '[$1]');
}
