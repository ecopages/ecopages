import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const corePackage = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as {
	exports: Record<string, unknown>;
};

describe('@ecopages/core package exports', () => {
	it('publishes the selected role entries and runtime-loaded entries only', () => {
		expect(Object.keys(corePackage.exports).sort()).toEqual(
			[
				'.',
				'./build',
				'./build/contracts',
				'./cli',
				'./client',
				'./config',
				'./config/write-types',
				'./create-app',
				'./declarations',
				'./env',
				'./errors',
				'./global-injector-bootstrap',
				'./hmr/client/hmr-runtime',
				'./integration',
				'./processor',
				'./processor/contract',
				'./server-graph',
				'./view-reference',
			].sort(),
		);
	});

	it('no longer exports the APIs the release removed', async () => {
		const integration = await import('./integration.ts');

		expect(integration).not.toHaveProperty('createAppBrowserClientEntry');
		expect(integration.AssetFactory).not.toHaveProperty('createContentScript');
		expect(integration.AssetFactory).not.toHaveProperty('createInlineContentScript');
		expect(integration.AssetFactory).toHaveProperty('createInlineScript');
	});

	it('exports isSameVendorGraph from the client entry for custom navigation runtimes', async () => {
		const client = await import('./client.ts');

		expect(typeof client.isSameVendorGraph).toBe('function');
	});
});
