import { test } from '../../../e2e/app-fixture.ts';
import { defineServerPatternsTests } from './server-patterns-tests';

test.describe('Middleware pages of a built app under `ecopages start`', () => {
	defineServerPatternsTests(test, { showsServerErrors: false, streams: true });
});
