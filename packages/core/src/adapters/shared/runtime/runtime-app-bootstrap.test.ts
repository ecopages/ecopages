import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { resolveEnvServeAddress, resolveRuntimeBinding, resolveServeRuntimeOrigin } from './runtime-app-bootstrap.ts';

describe('resolveServeRuntimeOrigin', () => {
	it('normalizes hostname and port into an origin string', () => {
		assert.equal(
			resolveServeRuntimeOrigin({
				hostname: '127.0.0.1',
				port: '4567',
			}),
			'http://127.0.0.1:4567',
		);
	});

	it('wraps bare IPv6 hostnames so the origin stays valid', () => {
		assert.equal(
			resolveServeRuntimeOrigin({
				hostname: '::1',
				port: 4567,
			}),
			'http://[::1]:4567',
		);
	});
});

describe('resolveEnvServeAddress', () => {
	it('reads ECOPAGES_PORT and ECOPAGES_HOSTNAME', () => {
		assert.deepEqual(
			resolveEnvServeAddress({ ECOPAGES_PORT: '4100', ECOPAGES_HOSTNAME: '127.0.0.1' } as NodeJS.ProcessEnv),
			{ hostname: '127.0.0.1', port: 4100 },
		);
	});

	it('falls back to the default dev address', () => {
		assert.deepEqual(resolveEnvServeAddress({} as NodeJS.ProcessEnv), { hostname: 'localhost', port: 3000 });
	});
});

describe('runtime app bootstrap', () => {
	it('prefers CLI binding values over environment values', () => {
		const binding = resolveRuntimeBinding({
			cliArgs: {
				preview: false,
				build: false,
				start: false,
				dev: true,
				serveOnly: false,
				keepGoing: false,
				port: 4321,
				hostname: '127.0.0.1',
			},
			serverOptions: {
				custom: true,
			},
			env: {
				ECOPAGES_PORT: '9999',
				ECOPAGES_HOSTNAME: 'env-host',
			} as NodeJS.ProcessEnv,
		});

		assert.equal(binding.allowPortFallback, false);
		assert.equal(binding.runtimeOrigin, 'http://127.0.0.1:4321');
		assert.deepEqual(binding.serveOptions, {
			port: 4321,
			hostname: '127.0.0.1',
			custom: true,
		});
		assert.equal(binding.watch, true);
	});

	it('marks the default preview port as implicit when no binding override is provided', () => {
		const binding = resolveRuntimeBinding({
			cliArgs: {
				preview: true,
				build: false,
				start: false,
				dev: false,
				serveOnly: false,
				keepGoing: false,
				port: undefined,
				hostname: undefined,
			},
			env: {} as NodeJS.ProcessEnv,
		});

		assert.equal(binding.serveOptions.port, 3000);
		assert.equal(binding.allowPortFallback, true);
	});

	it('marks ECOPAGES_PORT as an explicit preview binding', () => {
		const binding = resolveRuntimeBinding({
			cliArgs: {
				preview: true,
				build: false,
				start: false,
				dev: false,
				serveOnly: false,
				keepGoing: false,
				port: undefined,
				hostname: undefined,
			},
			env: {
				ECOPAGES_PORT: '3000',
			} as NodeJS.ProcessEnv,
		});

		assert.equal(binding.serveOptions.port, 3000);
		assert.equal(binding.allowPortFallback, false);
	});
});
