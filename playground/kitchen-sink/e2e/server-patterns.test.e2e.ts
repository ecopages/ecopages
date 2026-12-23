import { test } from '../../../e2e/base-test.ts';
import { defineServerPatternsTests } from './server-patterns-tests';

test.describe('Middleware pages under `ecopages dev` @content', () => {
	defineServerPatternsTests(test, { showsServerErrors: true, streams: false });
});
