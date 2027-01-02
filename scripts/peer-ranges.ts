import path from 'node:path';
import { findPublishablePackageDirs, readJsonFile } from './package-utils.ts';

/** The packages released from the Radiant repository that published Ecopages packages declare as peers. */
export const RADIANT_PACKAGES = ['@ecopages/radiant', '@ecopages/jsx', '@ecopages/signals'] as const;

export type PeerRangeRegistry = {
	/** The version the registry tags `latest`. */
	latest(packageName: string): string;
	/** Whether the published `version` satisfies `range`. */
	satisfies(packageName: string, range: string, version: string): boolean;
};

export type PeerRangeViolation = {
	packageName: string;
	peerName: string;
	range: string;
	latest: string;
};

/**
 * The peer ranges on Radiant packages, in the publishable packages under `packagesRoot`, that exclude the latest
 * published version.
 *
 * @remarks
 * Before 1.0 a caret range stops at the next minor, so a Radiant minor published after an Ecopages release leaves
 * that release uninstallable beside it until Ecopages widens the range.
 */
export function findStalePeerRanges(packagesRoot: string, registry: PeerRangeRegistry): PeerRangeViolation[] {
	const latestByPeer = new Map<string, string>();
	const violations: PeerRangeViolation[] = [];
	for (const packageDir of findPublishablePackageDirs(packagesRoot)) {
		const manifest = readJsonFile<{ name: string; peerDependencies?: Record<string, string> }>(
			path.join(packageDir, 'package.json'),
		);
		for (const peerName of RADIANT_PACKAGES) {
			const range = manifest.peerDependencies?.[peerName];
			if (range === undefined) continue;
			let latest = latestByPeer.get(peerName);
			if (latest === undefined) {
				latest = registry.latest(peerName);
				latestByPeer.set(peerName, latest);
			}
			if (!registry.satisfies(peerName, range, latest)) {
				violations.push({ packageName: manifest.name, peerName, range, latest });
			}
		}
	}
	return violations;
}
