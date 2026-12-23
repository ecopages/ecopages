import { expect, test } from '../../base-test.ts';
import { registerReactAppTests } from './react-production-start.e2e-shared';

test.describe('A React app under `ecopages preview`', () => {
	registerReactAppTests(test, {
		rendersRequests: false,
		preloadsModules: true,
		checkReactModule: (reactModule) => {
			expect(reactModule.cacheControl).toBe('public, max-age=31536000, immutable');
		},
	});
});
