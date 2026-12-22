import { test } from '../../../e2e/app-fixture.ts';
import { defineStreamingTests } from './streaming-tests';

test.describe('Streaming demo pages of a built app under `ecopages start`', () => {
	defineStreamingTests(test, { streams: true });
});
