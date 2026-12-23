import { test } from '@playwright/test';
import { defineServerPatternsTests } from './server-patterns-tests';

test.describe('Middleware pages under `ecopages dev` @content', () => {
	defineServerPatternsTests(test, { showsServerErrors: true, streams: false });
});
