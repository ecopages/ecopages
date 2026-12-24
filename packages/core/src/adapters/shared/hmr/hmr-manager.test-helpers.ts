import fs from 'node:fs';
import os from 'node:os';
import { path } from '@ecopages/file-system/path';
import { onTestFinished } from 'vitest';
import { finalizeEcoPagesConfig } from '../../../config/assembly/finalize-config.ts';
import type { EcoPagesAppConfig } from '../../../config/internal-types.ts';
import type { ClientBridgeEvent, IClientBridge } from '../../../types/contracts.ts';
import { HmrManager } from './hmr-manager.ts';

/**
 * Creates a directory under `os.tmpdir()` that is removed when the test finishes.
 */
export function createTempRoot(prefix: string): string {
	const root = path.fromNative(fs.mkdtempSync(path.join(os.tmpdir(), `${prefix}-`)));
	onTestFinished(() => {
		fs.rmSync(root, { recursive: true, force: true });
	});
	return root;
}

/**
 * Writes a source file, creating its directories, and returns its path.
 */
export function writeSourceFile(rootDir: string, relativePath: string, source: string): string {
	const filePath = path.join(rootDir, relativePath);
	fs.mkdirSync(path.dirname(filePath), { recursive: true });
	fs.writeFileSync(filePath, source, 'utf8');
	return filePath;
}

/**
 * Starts a Node HMR manager over `config` with a bridge that records what it broadcasts.
 *
 * @remarks
 * `subscriberCount` is what the bridge reports as connected browsers, and `now` the clock of the vendor registry's retry
 * cooldown. The manager stops when the test finishes.
 * `broadcasts` holds each event without its batch and change numbers, and `batches` and `changes` hold those, in the
 * same order, so a test compares what an event says apart from the batch it came in.
 */
export function startHmrManager(
	config: EcoPagesAppConfig,
	subscriberCount = 0,
	now?: () => number,
): {
	manager: HmrManager;
	broadcasts: ClientBridgeEvent[];
	batches: Array<number | undefined>;
	changes: Array<number | undefined>;
} {
	const broadcasts: ClientBridgeEvent[] = [];
	const batches: Array<number | undefined> = [];
	const changes: Array<number | undefined> = [];
	const bridge: IClientBridge = {
		subscriberCount,
		broadcast: ({ batch, change, ...event }) => {
			broadcasts.push(event);
			batches.push(batch);
			changes.push(change);
		},
		reload: () => bridge.broadcast({ type: 'reload' }),
		cssUpdate: () => {},
		update: () => {},
		error: (message) => bridge.broadcast({ type: 'error', message }),
	};
	const manager = new HmrManager({ appConfig: config, bridge, now });
	onTestFinished(() => manager.stop());
	return { manager, broadcasts, batches, changes };
}

/**
 * Starts a Node HMR manager over a default app config rooted at `rootDir`.
 */
export async function startHmrManagerAt(rootDir: string, subscriberCount = 0, now?: () => number) {
	return startHmrManager(await finalizeEcoPagesConfig({ rootDir }), subscriberCount, now);
}
